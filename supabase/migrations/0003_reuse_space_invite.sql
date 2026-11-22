-- =============================================================================
-- 0003_reuse_space_invite.sql
-- =============================================================================
-- Purpose
--   Replaces the body of public.create_space_invite(uuid) so that clicking
--   "Invite people" repeatedly no longer creates a new invitation every time:
--     * 'You must be signed in.' if auth.uid() is null (checked first);
--     * 'Only Space owners and admins can create invites.' unless the caller is an
--       owner or admin of the Space (public.is_space_admin), same message as 0001;
--     * if the Space already has a USABLE invitation, that invitation is returned and
--       nothing is written. Usable means exactly what join_space_with_code (0002)
--       accepts for a non-member: revoked_at is null and expires_at > now() and
--       uses < max_uses. If several are usable, the one with the latest expires_at is
--       returned (tie-break: latest created_at);
--     * only when none is usable is a new invitation inserted, with the existing column
--       defaults (7-day expiry, max_uses 20, random code);
--     * calls for the same Space are serialised with a transaction-scoped advisory lock,
--       so rapid or parallel calls cannot create duplicate active invitations.
--   Signature and return shape are unchanged:
--     create_space_invite(target_space_id uuid) returns table(invite_code text, expires_at timestamptz)
--   CREATE OR REPLACE (no drop) keeps the function's OID and therefore its existing
--   grants. This migration does NOT change any grants or revokes: permission
--   remediation (e.g. revoking EXECUTE from anon) is out of scope. Anonymous callers
--   still get 'You must be signed in.' from the body.
--   This migration changes no tables, indexes, policies or other functions.
--
-- How to apply
--   Apply manually in the Supabase Dashboard SQL Editor after PO approval; never via
--   `supabase db push` (and never via `supabase migration repair`). Paste and run the
--   WHOLE file in one go: it runs in a single explicit transaction.
--   If any statement fails, run `rollback;` before retrying, because the editor
--   session may be left in an aborted transaction.
--   If the RPC returns PGRST202 right after applying, run: notify pgrst, 'reload schema';
--
-- Re-running
--   Safe to re-run: CREATE OR REPLACE with the same signature always produces the same
--   end state, and no grants are touched.
--
-- Rollback. Restores the exact 0001 body (always inserts a new invitation). No drop is
-- needed because the signature and return type are the same, so grants are preserved.
-- Run these in one SQL Editor execution:
--
--   begin;
--   create or replace function public.create_space_invite(target_space_id uuid)
--   returns table(invite_code text, expires_at timestamptz)
--   language plpgsql security definer set search_path = ''
--   as $$
--   declare new_invite public.space_invitations%rowtype;
--   begin
--     if not public.is_space_admin(target_space_id) then raise exception 'Only Space owners and admins can create invites.'; end if;
--     insert into public.space_invitations(space_id, created_by)
--     values (target_space_id, auth.uid())
--     returning * into new_invite;
--     return query select new_invite.invite_code, new_invite.expires_at;
--   end;
--   $$;
--   commit;
--
-- Implementation notes
--   * invite_code and expires_at are OUT parameters, so they are plpgsql variables
--     inside the body. Every column reference is therefore alias-qualified (i.) or read
--     from a %rowtype record, never written bare.
--   * Concurrency: why a transaction-scoped advisory lock, keyed on the Space id.
--       - The lock is taken BEFORE the "find a usable invite" select. A second caller
--         for the same Space blocks until the first transaction commits or rolls back.
--         Under READ COMMITTED (PostgREST's default) each plpgsql statement takes a
--         new snapshot, so when the second caller's select runs it sees the
--         invitation the first caller inserted and returns it instead of inserting.
--       - Not SELECT ... FOR UPDATE on public.spaces: that row lock conflicts with the
--         FOR KEY SHARE locks every FK insert referencing the Space takes
--         (space_members, space_invitations, future child tables), so inviting would
--         block, and be blocked by, unrelated writes to the Space. It would also lock
--         a row we don't intend to change.
--       - Not a partial unique index: "usable" depends on expires_at > now(), and
--         index predicates must be immutable, so the index can't express "not expired".
--       - The xact lock is released automatically at commit/rollback (no unlock call,
--         no leak if the function raises). Different Spaces hash to different keys, so
--         they do not wait on each other (a 64-bit hash collision would only cause a
--         harmless brief wait).
--       - Callers that are not signed in or not admins are rejected before the lock,
--         so they cannot hold it.
-- =============================================================================

begin;

create or replace function public.create_space_invite(target_space_id uuid)
returns table(invite_code text, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  existing_invite public.space_invitations%rowtype;
  new_invite      public.space_invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  if not public.is_space_admin(target_space_id) then
    raise exception 'Only Space owners and admins can create invites.';
  end if;

  -- Serialise invite creation per Space for the rest of this transaction.
  -- See "Concurrency" in the header for why this is an advisory lock and not a row
  -- lock on public.spaces or a partial unique index.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('together.space_invite:' || target_space_id::text, 0)
  );

  -- Reuse: same liveness rule as join_space_with_code (0002).
  select i.* into existing_invite
  from public.space_invitations i
  where i.space_id = target_space_id
    and i.revoked_at is null
    and i.expires_at > now()
    and i.uses < i.max_uses
  order by i.expires_at desc, i.created_at desc
  limit 1;

  if found then
    return query select existing_invite.invite_code, existing_invite.expires_at;
    return;
  end if;

  -- None usable: create one with the column defaults (7 days, 20 uses, random code).
  insert into public.space_invitations (space_id, created_by)
  values (target_space_id, auth.uid())
  returning * into new_invite;

  return query select new_invite.invite_code, new_invite.expires_at;
end;
$$;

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
--     That aborts the statement, so any invitation it inserted is undone. The values
--     you need are in the error text.
--   * An error that does NOT start with RESULT: (or SETUP:) means the check itself failed.
--     That error also aborts the statement, so nothing is saved in that case either.
--
-- (h) Helper query (read-only): Spaces with their owners/admins and usable-invite count.
--     Pick <SPACE_ID> and an owner or admin of it as <ADMIN_USER_ID>.
--
-- select s.id as space_id, s.name, sm.user_id, sm.role,
--        (select count(*) from public.space_invitations i
--          where i.space_id = s.id and i.revoked_at is null
--            and i.expires_at > now() and i.uses < i.max_uses) as usable_invites
--   from public.spaces s join public.space_members sm on sm.space_id = s.id
--  where sm.role in ('owner','admin')
--  order by s.name, sm.role;
--
--   Impersonation: each block sets request.jwt.claims (transaction-local) so auth.uid()
--   returns the given user, then runs `set local role authenticated`. It goes back with
--   `reset role` before the final read.
--
-- (a) Privilege check (grants must be unchanged by this migration). Expected:
--     auth_exec = true (anon_exec is whatever it was before; this migration does not
--     touch it).
--
-- select has_function_privilege('anon', 'public.create_space_invite(uuid)', 'execute') as anon_exec,
--        has_function_privilege('authenticated', 'public.create_space_invite(uuid)', 'execute') as auth_exec;
--
-- (b1) Owner/admin calls the function twice. Expected error text:
--      RESULT: same_code=true usable_before=N usable_after=M (rolled back)
--      where M = N if N >= 1 (an existing invite was reused), and M = 1 if N = 0
--      (exactly one new invite was created and then reused by the second call).
--
-- do $$
-- declare
--   v_space         uuid := '<SPACE_ID>';
--   v_user          text := '<ADMIN_USER_ID>';
--   v_usable_before integer;
--   v_usable_after  integer;
--   r1              record;
--   r2              record;
-- begin
--   if not exists (select 1 from public.space_members sm
--                   where sm.space_id = v_space and sm.user_id = v_user::uuid
--                     and sm.role in ('owner','admin')) then
--     raise exception 'SETUP: % is not an owner/admin of %', v_user, v_space;
--   end if;
--
--   select count(*) into v_usable_before
--   from public.space_invitations i
--   where i.space_id = v_space and i.revoked_at is null
--     and i.expires_at > now() and i.uses < i.max_uses;
--
--   perform set_config('request.jwt.claims',
--                      json_build_object('sub', v_user, 'role', 'authenticated')::text,
--                      true);
--   set local role authenticated;
--
--   select * into r1 from public.create_space_invite(v_space);
--   select * into r2 from public.create_space_invite(v_space);
--
--   reset role;
--
--   select count(*) into v_usable_after
--   from public.space_invitations i
--   where i.space_id = v_space and i.revoked_at is null
--     and i.expires_at > now() and i.uses < i.max_uses;
--
--   raise exception 'RESULT: same_code=% usable_before=% usable_after=% (rolled back)',
--     (r1.invite_code = r2.invite_code), v_usable_before, v_usable_after;
-- end
-- $$;
--
-- (b2) Optional: a non-admin (plain member or non-member) is rejected. Expected:
--      RESULT: error="Only Space owners and admins can create invites." (rolled back)
--
-- do $$
-- declare
--   v_space   uuid := '<SPACE_ID>';
--   v_user    text := '<NON_ADMIN_USER_ID>';
--   v_outcome text;
--   r         record;
-- begin
--   perform set_config('request.jwt.claims',
--                      json_build_object('sub', v_user, 'role', 'authenticated')::text,
--                      true);
--   set local role authenticated;
--
--   begin
--     select * into r from public.create_space_invite(v_space);
--     v_outcome := format('UNEXPECTED SUCCESS code=%s', r.invite_code);
--   exception when others then
--     v_outcome := format('error="%s"', sqlerrm);
--   end;
--
--   reset role;
--
--   raise exception 'RESULT: % (rolled back)', v_outcome;
-- end
-- $$;
-- =============================================================================
