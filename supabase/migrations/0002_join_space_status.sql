-- =============================================================================
-- 0002_join_space_status.sql
-- =============================================================================
-- Purpose
--   Replaces public.join_space_with_code(text) so that it:
--     * returns table(space_id uuid, status text, role text), where status is
--       'joined' or 'already_member' (a function's return type can't be changed
--       with CREATE OR REPLACE, so it is dropped and recreated in one transaction);
--     * checks membership first (PO decision Q3 / Option M): a caller who is already
--       a member of the code's Space gets 'already_member' with their existing role,
--       even if the code is expired, revoked or exhausted, and nothing is written;
--     * increments space_invitations.uses only when a membership row was actually
--       inserted (fixes the P3 bug where a re-join used up an invite);
--     * gives non-members one message for a missing, revoked, expired or exhausted
--       code: 'That invite code is invalid, expired, or has reached its limit.';
--     * can be executed by `authenticated` only (EXECUTE revoked from PUBLIC and anon).
--   This migration changes no tables, policies, grocery objects or other functions.
--
-- How to apply
--   Apply manually in the Supabase Dashboard SQL Editor after PO approval; never via
--   `supabase db push` (and never via `supabase migration repair`). Paste and run the
--   WHOLE file in one go: it runs in a single explicit transaction, so other sessions
--   see either the old function or the new one, never neither.
--   If any statement fails, run `rollback;` before retrying, because the editor
--   session may be left in an aborted transaction.
--   If the RPC returns PGRST202 right after applying, run: notify pgrst, 'reload schema';
--
-- Re-running
--   Safe to re-run: drop-if-exists (exact signature, no cascade) + create +
--   revoke/grant always produce the same end state.
--
-- Rollback (architect spec 3.3, note 6). Restores the 0001 behaviour, including the P3
-- bug. Because of Supabase's default privileges, anon gets EXECUTE back too. Revert or
-- hide the join UI at the same time, or every join will show the generic error.
-- Run these in one SQL Editor execution:
--
--   begin;
--   drop function public.join_space_with_code(text);
--   create or replace function public.join_space_with_code(code text)
--   returns uuid language plpgsql security definer set search_path = ''
--   as $$
--   declare invitation public.space_invitations%rowtype;
--   begin
--     if auth.uid() is null then raise exception 'You must be signed in.'; end if;
--     select * into invitation from public.space_invitations
--     where invite_code = upper(trim(code))
--       and revoked_at is null and expires_at > now() and uses < max_uses
--     for update;
--     if not found then raise exception 'That invite code is invalid, expired, or has reached its limit.'; end if;
--     insert into public.space_members(space_id, user_id, role)
--     values (invitation.space_id, auth.uid(), 'member')
--     on conflict (space_id, user_id) do nothing;
--     update public.space_invitations set uses = uses + 1 where id = invitation.id;
--     return invitation.space_id;
--   end;
--   $$;
--   grant execute on function public.join_space_with_code(text) to authenticated;
--   commit;
--
-- Implementation notes
--   * The OUT parameters (space_id, status, role) become plpgsql variables, so every
--     column reference is alias-qualified (i., sm.). ON CONFLICT has no target,
--     because a target list would be ambiguous with the OUT parameters. The PK
--     (space_id, user_id) is the only unique constraint on public.space_members, so
--     leaving out the target is equivalent.
--   * FOR UPDATE on the invitation row serialises every join on the same code.
-- =============================================================================

begin;

drop function if exists public.join_space_with_code(text);

create function public.join_space_with_code(code text)
returns table(space_id uuid, status text, role text)
language plpgsql security definer set search_path = ''
as $$
declare
  invitation public.space_invitations%rowtype;
  existing_role text;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  -- Option M: lock the invitation by code only. Validity is checked after membership.
  select i.* into invitation
  from public.space_invitations i
  where i.invite_code = upper(trim(code))
  for update;

  if not found then
    raise exception 'That invite code is invalid, expired, or has reached its limit.';
  end if;

  -- Existing member: recognised regardless of expiry, revocation or exhaustion.
  -- Role kept, no use consumed, no writes.
  select sm.role into existing_role
  from public.space_members sm
  where sm.space_id = invitation.space_id
    and sm.user_id = auth.uid();

  if found then
    return query select invitation.space_id, 'already_member'::text, existing_role;
    return;
  end if;

  -- Non-member: the code must be live. Same message as a missing code (no enumeration oracle).
  if invitation.revoked_at is not null
     or invitation.expires_at <= now()
     or invitation.uses >= invitation.max_uses then
    raise exception 'That invite code is invalid, expired, or has reached its limit.';
  end if;

  insert into public.space_members (space_id, user_id, role)
  values (invitation.space_id, auth.uid(), 'member')
  on conflict do nothing;  -- no conflict target: see the implementation notes in the header

  if not found then
    -- The same user joined this Space at the same moment through a different code.
    -- The other transaction consumed its own use, so this one doesn't increment.
    select sm.role into existing_role
    from public.space_members sm
    where sm.space_id = invitation.space_id
      and sm.user_id = auth.uid();

    return query select invitation.space_id, 'already_member'::text, existing_role;
    return;
  end if;

  -- Only reached after an actual insert.
  update public.space_invitations i
  set uses = i.uses + 1
  where i.id = invitation.id;

  return query select invitation.space_id, 'joined'::text, 'member'::text;
end;
$$;

revoke all on function public.join_space_with_code(text) from public, anon;
grant execute on function public.join_space_with_code(text) to authenticated;

commit;

-- =============================================================================
-- POST-APPLY VERIFICATION (commented out on purpose; pasting this file does NOT run it)
-- =============================================================================
-- Run these by hand in a NEW SQL Editor tab AFTER the migration above has been applied.
--
-- HOW TO RUN
--   Uncomment ONE block at a time and run it as a single execution. An error starting
--   with RESULT: is the expected output; it means nothing was saved.
--   * Copy one block into a new query tab and remove the leading "-- " from each line.
--   * Never highlight and run individual lines: each block must run as one execution.
--   * Each (b) block is a single DO statement that ALWAYS ends by raising an exception.
--     That aborts the statement, so the membership insert and the uses increment are
--     undone. The values you need are in the error text.
--   * An error that does NOT start with RESULT: (or SETUP:) means the check itself failed.
--     That error also aborts the statement, so nothing is saved in that case either.
--
-- (h) Helper queries for filling in the placeholders (read-only, run one at a time).
--
--   Spaces and their members (pick <OWNER_USER_ID>, and a user who is NOT in that
--   Space as <OTHER_USER_ID>):
-- select s.id, s.name, sm.user_id, sm.role from public.spaces s join public.space_members sm on sm.space_id = s.id order by s.name, sm.role;
--
--   All users (to find a non-member for <OTHER_USER_ID>):
-- select u.id, u.email, u.created_at from auth.users u order by u.created_at desc;
--
--   Latest invite codes per Space, with liveness (pick <INVITE_CODE>):
-- select s.name, i.invite_code, i.uses, i.max_uses, i.expires_at, i.revoked_at,
--        (i.revoked_at is null and i.expires_at > now() and i.uses < i.max_uses) as is_live,
--        i.created_at
--   from public.space_invitations i join public.spaces s on s.id = i.space_id
--  order by s.name, i.created_at desc;
--
--   Placeholders:
--     <OWNER_USER_ID>  auth.users.id of the owner of the Space that <INVITE_CODE> belongs to
--     <OTHER_USER_ID>  auth.users.id of a user who is NOT a member of that Space
--     <INVITE_CODE>    an invite code of that Space. For (b2) it must be live
--                      (is_live = true above). For (b1) any code of that Space works.
--
--   Impersonation: each block sets request.jwt.claims (transaction-local) so auth.uid()
--   returns the given user, then runs `set local role authenticated`, which is a valid
--   SQL command inside plpgsql. It goes back with `reset role` (to the session user,
--   e.g. postgres in the SQL Editor) rather than a hard-coded role name, so the "after"
--   reads run with the same role as the "before" reads.
--
-- (a) Privilege check. Expected: anon_exec = false, auth_exec = true.
--
-- select has_function_privilege('anon', 'public.join_space_with_code(text)', 'execute') as anon_exec,
--        has_function_privilege('authenticated', 'public.join_space_with_code(text)', 'execute') as auth_exec;
--
-- (b1) Existing owner, own code. Expected error text:
--      RESULT: status=already_member role=owner uses_before=N uses_after=N (rolled back)
--      (uses_before = uses_after)
--
-- do $$
-- declare
--   v_code        text := '<INVITE_CODE>';
--   v_user        text := '<OWNER_USER_ID>';
--   v_uses_before integer;
--   v_uses_after  integer;
--   r             record;
-- begin
--   select i.uses into v_uses_before
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--   if not found then
--     raise exception 'SETUP: invite code % not found', v_code;
--   end if;
--
--   perform set_config('request.jwt.claims',
--                      json_build_object('sub', v_user, 'role', 'authenticated')::text,
--                      true);
--   set local role authenticated;
--
--   select * into r from public.join_space_with_code(v_code);
--
--   reset role;
--
--   select i.uses into v_uses_after
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--
--   raise exception 'RESULT: status=% role=% uses_before=% uses_after=% (rolled back)',
--     r.status, r.role, v_uses_before, v_uses_after;
-- end
-- $$;
--
-- (b2) Non-member, live code. Expected error text:
--      RESULT: status=joined role=member uses_before=N uses_after=N+1 member_rows=1 (rolled back)
--
-- do $$
-- declare
--   v_code        text := '<INVITE_CODE>';
--   v_user        text := '<OTHER_USER_ID>';
--   v_uses_before integer;
--   v_uses_after  integer;
--   v_member_rows integer;
--   r             record;
-- begin
--   select i.uses into v_uses_before
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--   if not found then
--     raise exception 'SETUP: invite code % not found', v_code;
--   end if;
--
--   perform set_config('request.jwt.claims',
--                      json_build_object('sub', v_user, 'role', 'authenticated')::text,
--                      true);
--   set local role authenticated;
--
--   select * into r from public.join_space_with_code(v_code);
--
--   reset role;
--
--   select i.uses into v_uses_after
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--
--   select count(*) into v_member_rows
--   from public.space_members sm
--   where sm.space_id = r.space_id
--     and sm.user_id = v_user::uuid;
--
--   raise exception 'RESULT: status=% role=% uses_before=% uses_after=% member_rows=% (rolled back)',
--     r.status, r.role, v_uses_before, v_uses_after, v_member_rows;
-- end
-- $$;
--
-- (b3) Optional, invalid code as a non-member. Expected error text:
--      RESULT: error="That invite code is invalid, expired, or has reached its limit." uses_before=n/a uses_after=n/a (rolled back)
--      You can replace 'NOTACODE' with a revoked, expired or exhausted code of a Space
--      that <OTHER_USER_ID> is not in. You get the same error, and uses_before = uses_after.
--
-- do $$
-- declare
--   v_code        text := 'NOTACODE';
--   v_user        text := '<OTHER_USER_ID>';
--   v_uses_before integer;
--   v_uses_after  integer;
--   v_outcome     text;
--   r             record;
-- begin
--   select i.uses into v_uses_before
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--
--   perform set_config('request.jwt.claims',
--                      json_build_object('sub', v_user, 'role', 'authenticated')::text,
--                      true);
--   set local role authenticated;
--
--   begin
--     select * into r from public.join_space_with_code(v_code);
--     v_outcome := format('UNEXPECTED SUCCESS status=%s role=%s', r.status, r.role);
--   exception when others then
--     v_outcome := format('error="%s"', sqlerrm);
--   end;
--
--   reset role;
--
--   select i.uses into v_uses_after
--   from public.space_invitations i
--   where i.invite_code = upper(trim(v_code));
--
--   raise exception 'RESULT: % uses_before=% uses_after=% (rolled back)',
--     v_outcome,
--     coalesce(v_uses_before::text, 'n/a'),
--     coalesce(v_uses_after::text, 'n/a');
-- end
-- $$;
-- =============================================================================
