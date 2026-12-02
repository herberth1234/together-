-- =============================================================================
-- 0004_expenses.sql  (Phase 3: expenses, balances, settlements, per-Space names)
-- =============================================================================
-- Adds 4 tables, 1 sequence, 18 functions and 8 triggers (only on the new tables). Changes nothing that already exists.
--
-- How to apply: after PO approval, paste the WHOLE file into the Supabase SQL Editor
--   and run it once. Never use `supabase db push` or `supabase migration repair`.
--   If a statement fails, run `rollback;` before trying again.
-- Re-running: safe. It keeps existing rows.
--
-- Rules
--   * USD only, stored as whole cents.
--   * Clients can only SELECT. Every write goes through a function below.
--   * Records are never edited or deleted, only canceled. Canceled rows stay readable.
--     Triggers enforce this, and that shares add up, for every writer.
--   * Balance = expenses paid - own shares + payments sent - payments received.
--     Canceled records don't count. Balances in a Space always add up to zero.
--   * All money writes in one Space run one at a time (advisory lock). `seq` gives their order.
--   * A record can't be canceled while a later payment in the Space is active. So every
--     active payment always stays valid against the active records that came before it.
--   * User ids in money records have no foreign key to auth.users. That keeps history and
--     balances intact when an account is deleted. The UI shows ids that are not in
--     list_space_members() as "Former member".
--   * A Space with money records can't be deleted (foreign keys without ON DELETE).
--   * An account counts as deleted when its auth.users row is gone or soft-deleted.
--
-- Rollback (ERASES all expense data; take a backup first). Run as one execution:
--   begin;
--   drop table public.expense_splits, public.expenses, public.settlements, public.space_member_names;
--   drop function public.cancel_settlement(uuid), public.cancel_expense(uuid),
--     public.record_settlement(uuid, uuid, uuid, uuid, bigint),
--     public.record_expense(uuid, uuid, text, bigint, uuid, uuid[]),
--     public.get_space_balances(uuid), public.set_my_space_name(uuid, text),
--     public.list_space_members(uuid), public.finance_guard_total(), public.finance_guard_delete(),
--     public.finance_guard_update(), public.finance_can_read(uuid),
--     public.finance_require_cancelable(uuid, bigint), public.finance_net(uuid, uuid),
--     public.finance_balances(uuid), public.finance_is_owner(uuid, uuid),
--     public.finance_is_active_member(uuid, uuid), public.finance_account_exists(uuid),
--     public.finance_lock(uuid);
--   drop sequence public.space_finance_seq;
--   commit;
-- =============================================================================

begin;

-- ---------------------------------------------------------------- tables

create sequence if not exists public.space_finance_seq;

create table if not exists public.space_member_names (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null,  -- no foreign key: the number stays reserved after an account is deleted
  member_number integer not null check (member_number > 0),
  name text check (name = btrim(name) and char_length(name) between 1 and 30 and position('@' in name) = 0),
  primary key (space_id, user_id),
  constraint space_member_names_number_key unique (space_id, member_number)
);
create unique index if not exists space_member_names_name_key
  on public.space_member_names (space_id, lower(name));

create table if not exists public.expenses (
  id uuid primary key,
  space_id uuid not null references public.spaces(id),
  seq bigint not null unique default nextval('public.space_finance_seq'),
  description text not null check (description = btrim(description) and char_length(description) between 1 and 120),
  amount_cents bigint not null check (amount_cents between 1 and 100000000),
  paid_by uuid not null,
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  canceled_by uuid,
  canceled_at timestamptz,
  check ((canceled_by is null) = (canceled_at is null))
);
create index if not exists expenses_space_seq_idx on public.expenses (space_id, seq desc);

create table if not exists public.expense_splits (
  expense_id uuid not null references public.expenses(id),
  user_id uuid not null,
  share_cents bigint not null check (share_cents >= 0),
  primary key (expense_id, user_id)
);

create table if not exists public.settlements (
  id uuid primary key,
  space_id uuid not null references public.spaces(id),
  seq bigint not null unique default nextval('public.space_finance_seq'),
  from_user uuid not null,
  to_user uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  canceled_by uuid,
  canceled_at timestamptz,
  check (from_user <> to_user),
  check (recorded_by in (from_user, to_user)),
  check ((canceled_by is null) = (canceled_at is null))
);
create index if not exists settlements_space_seq_idx on public.settlements (space_id, seq desc);

-- ---------------------------------------------------------------- access

alter table public.space_member_names enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;

-- Supabase grants everything on new objects to anon and authenticated by default.
revoke all on table public.space_member_names, public.expenses, public.expense_splits, public.settlements
  from public, anon, authenticated;
revoke all on sequence public.space_finance_seq from public, anon, authenticated;
grant select on table public.expenses, public.expense_splits, public.settlements to authenticated;
-- space_member_names has no grants or policies: read it through list_space_members().

-- ---------------------------------------------------------------- internal helpers (clients can't call these)

create or replace function public.finance_lock(target_space_id uuid)
returns void language sql volatile security definer set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('together.space_finance:' || target_space_id::text, 0));
$$;

create or replace function public.finance_account_exists(target_user_id uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = target_user_id and u.deleted_at is null);
$$;

create or replace function public.finance_is_active_member(target_space_id uuid, target_user_id uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select public.finance_account_exists(target_user_id) and exists (
    select 1 from public.space_members sm
    where sm.space_id = target_space_id and sm.user_id = target_user_id);
$$;

create or replace function public.finance_is_owner(target_space_id uuid, target_user_id uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = target_space_id and sm.user_id = target_user_id and sm.role = 'owner');
$$;

create or replace function public.finance_balances(target_space_id uuid)
returns table(user_id uuid, balance_cents bigint)
language sql volatile security definer set search_path = ''
as $$
  select m.user_id, sum(m.cents)::bigint
  from (
    select e.paid_by as user_id, e.amount_cents as cents
      from public.expenses e where e.space_id = target_space_id and e.canceled_at is null
    union all
    select s.user_id, -s.share_cents
      from public.expense_splits s join public.expenses e on e.id = s.expense_id
      where e.space_id = target_space_id and e.canceled_at is null
    union all
    select t.from_user, t.amount_cents
      from public.settlements t where t.space_id = target_space_id and t.canceled_at is null
    union all
    select t.to_user, -t.amount_cents
      from public.settlements t where t.space_id = target_space_id and t.canceled_at is null
    union all
    select sm.user_id, 0 from public.space_members sm where sm.space_id = target_space_id
  ) m
  group by m.user_id;
$$;

create or replace function public.finance_net(target_space_id uuid, target_user_id uuid)
returns bigint language sql volatile security definer set search_path = ''
as $$
  select coalesce((select b.balance_cents from public.finance_balances(target_space_id) b
                   where b.user_id = target_user_id), 0);
$$;

create or replace function public.finance_require_cancelable(target_space_id uuid, record_seq bigint)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.settlements t
             where t.space_id = target_space_id and t.canceled_at is null and t.seq > record_seq) then
    raise exception 'Cancel the later payments in this Space first, newest first.';
  end if;
end;
$$;

-- Used by the read policies. Only answers about the caller, so it is safe to expose.
create or replace function public.finance_can_read(target_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.finance_is_active_member(target_space_id, (select auth.uid()));
$$;

drop policy if exists "Members can read Space expenses" on public.expenses;
create policy "Members can read Space expenses" on public.expenses
for select to authenticated using (public.finance_can_read(space_id));

drop policy if exists "Members can read Space expense splits" on public.expense_splits;
create policy "Members can read Space expense splits" on public.expense_splits
for select to authenticated using (exists (
  select 1 from public.expenses e
  where e.id = expense_splits.expense_id and public.finance_can_read(e.space_id)
));

drop policy if exists "Members can read Space settlements" on public.settlements;
create policy "Members can read Space settlements" on public.settlements
for select to authenticated using (public.finance_can_read(space_id));

-- ---------------------------------------------------------------- safety net for every writer, including service_role

-- Money records can't be edited. The only change allowed is canceling, once.
create or replace function public.finance_guard_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if to_jsonb(new) - 'canceled_by' - 'canceled_at' is distinct from to_jsonb(old) - 'canceled_by' - 'canceled_at'
     or (to_jsonb(old) ->> 'canceled_at') is not null then
    raise exception 'Money records can only be canceled, and only once.';
  end if;
  return new;
end;
$$;

-- Money records can't be deleted one by one.
create or replace function public.finance_guard_delete()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  raise exception 'Money records can''t be deleted.';
end;
$$;

-- Checked at commit: the shares of an expense always add up to its amount.
create or replace function public.finance_guard_total()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  target uuid := coalesce(to_jsonb(new) ->> 'expense_id', to_jsonb(new) ->> 'id')::uuid;
begin
  if (select e.amount_cents from public.expenses e where e.id = target)
     is distinct from (select sum(s.share_cents) from public.expense_splits s where s.expense_id = target) then
    raise exception 'Expense shares must add up to the total.';
  end if;
  return null;
end;
$$;

create or replace trigger expenses_guard_update before update on public.expenses
  for each row execute function public.finance_guard_update();
create or replace trigger expense_splits_guard_update before update on public.expense_splits
  for each row execute function public.finance_guard_update();
create or replace trigger settlements_guard_update before update on public.settlements
  for each row execute function public.finance_guard_update();
create or replace trigger expenses_guard_delete before delete or truncate on public.expenses
  for each statement execute function public.finance_guard_delete();
create or replace trigger expense_splits_guard_delete before delete or truncate on public.expense_splits
  for each statement execute function public.finance_guard_delete();
create or replace trigger settlements_guard_delete before delete or truncate on public.settlements
  for each statement execute function public.finance_guard_delete();
drop trigger if exists expenses_guard_total on public.expenses;
create constraint trigger expenses_guard_total after insert on public.expenses
  deferrable initially deferred for each row execute function public.finance_guard_total();
drop trigger if exists expense_splits_guard_total on public.expense_splits;
create constraint trigger expense_splits_guard_total after insert on public.expense_splits
  deferrable initially deferred for each row execute function public.finance_guard_total();

-- ---------------------------------------------------------------- names

-- Gives every current member a permanent number, then returns a safe label for each.
-- Never reads email addresses or profiles.display_name (which starts as part of the email).
create or replace function public.list_space_members(target_space_id uuid)
returns table(user_id uuid, label text, has_chosen_name boolean, is_you boolean, role text)
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if not public.finance_is_active_member(target_space_id, auth.uid()) then
    raise exception 'You are not a member of this Space.';
  end if;

  if exists (select 1 from public.space_members sm
             where sm.space_id = target_space_id
               and public.finance_account_exists(sm.user_id)
               and not exists (select 1 from public.space_member_names n
                               where n.space_id = sm.space_id and n.user_id = sm.user_id))
     or exists (select 1 from public.space_member_names n
                where n.space_id = target_space_id and n.name is not null
                  and not public.finance_is_active_member(n.space_id, n.user_id)) then
    perform public.finance_lock(target_space_id);
    -- People who left keep their number but not their chosen name.
    update public.space_member_names n set name = null
    where n.space_id = target_space_id and n.name is not null
      and not public.finance_is_active_member(n.space_id, n.user_id);
    insert into public.space_member_names (space_id, user_id, member_number)
    select target_space_id, sm.user_id,
           (select coalesce(max(n.member_number), 0) from public.space_member_names n
             where n.space_id = target_space_id)
           + row_number() over (order by sm.joined_at, sm.user_id)
    from public.space_members sm
    where sm.space_id = target_space_id
      and public.finance_account_exists(sm.user_id)
      and not exists (select 1 from public.space_member_names n
                      where n.space_id = sm.space_id and n.user_id = sm.user_id);
  end if;

  return query
    select sm.user_id, coalesce(n.name, 'Member ' || n.member_number::text),
           n.name is not null, sm.user_id = auth.uid(), sm.role
    from public.space_members sm
    join public.space_member_names n on n.space_id = sm.space_id and n.user_id = sm.user_id
    where sm.space_id = target_space_id and public.finance_account_exists(sm.user_id)
    order by n.member_number;
end;
$$;

create or replace function public.set_my_space_name(target_space_id uuid, new_name text)
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare
  clean text := btrim(regexp_replace(normalize(new_name, NFKC), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if not public.finance_is_active_member(target_space_id, auth.uid()) then
    raise exception 'You are not a member of this Space.';
  end if;
  if clean is null or char_length(clean) not between 1 and 30 then
    raise exception 'Name must be 1-30 characters.';
  end if;
  if position('@' in clean) > 0 then raise exception 'Name can''t contain @.'; end if;
  -- Control, zero-width and direction-changing characters could make two names look the same.
  if clean ~ '[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\U0001D173-\U0001D17A\U000E0000-\U000E01EF]' then
    raise exception 'Name contains characters that aren''t allowed.';
  end if;
  -- These would be confused with labels the app generates.
  if lower(clean) in ('you', 'former member') or lower(clean) ~ '^member\s*\d+$' then
    raise exception 'Please choose a different name.';
  end if;

  perform public.list_space_members(target_space_id);  -- makes sure the caller has a row
  perform public.finance_lock(target_space_id);  -- name changes take turns, so swapping names can't deadlock
  begin
    update public.space_member_names n set name = clean
    where n.space_id = target_space_id and n.user_id = auth.uid();
  exception when unique_violation then
    raise exception 'That name is already taken in this Space.';
  end;
  return clean;
end;
$$;

-- ---------------------------------------------------------------- money

create or replace function public.get_space_balances(target_space_id uuid)
returns table(user_id uuid, balance_cents bigint)
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if not public.finance_is_active_member(target_space_id, auth.uid()) then
    raise exception 'You are not a member of this Space.';
  end if;
  return query select b.user_id, b.balance_cents from public.finance_balances(target_space_id) b order by b.user_id;
end;
$$;

-- record_id is made by the client and reused on retry, so a double click saves once.
create or replace function public.record_expense(
  record_id uuid, target_space_id uuid, expense_description text,
  total_cents bigint, payer_id uuid, participant_ids uuid[])
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  existing public.expenses%rowtype;
  people uuid[];
  n integer;
  clean text := btrim(expense_description);
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if not public.finance_is_active_member(target_space_id, auth.uid()) then
    raise exception 'You are not a member of this Space.';
  end if;
  if record_id is null then raise exception 'Missing record id.'; end if;
  if clean is null or char_length(clean) not between 1 and 120 then
    raise exception 'Description must be 1-120 characters.';
  end if;
  if total_cents is null or total_cents not between 1 and 100000000 then
    raise exception 'Amount must be between $0.01 and $1,000,000.00.';
  end if;
  select array_agg(distinct p order by p), count(*) into people, n from unnest(participant_ids) p;
  if n = 0 or n > 100 or array_position(people, null) is not null or n <> cardinality(people) then
    raise exception 'Choose each person once, and at least one person.';
  end if;

  perform public.finance_lock(target_space_id);

  select e.* into existing from public.expenses e where e.id = record_id;
  if found then
    if existing.space_id = target_space_id and existing.recorded_by = auth.uid()
       and existing.description = clean and existing.amount_cents = total_cents and existing.paid_by = payer_id
       and people = (select array_agg(s.user_id order by s.user_id) from public.expense_splits s where s.expense_id = record_id) then
      return record_id;
    end if;
    raise exception 'This record id was already used.';
  end if;

  if payer_id is null or not public.finance_is_active_member(target_space_id, payer_id) then
    raise exception 'The payer must be a member of this Space.';
  end if;
  if exists (select 1 from unnest(people) p where not public.finance_is_active_member(target_space_id, p)) then
    raise exception 'Everyone sharing the expense must be a member of this Space.';
  end if;
  if people = array[payer_id] then
    raise exception 'Choose someone other than the payer to share this expense.';
  end if;

  begin
    insert into public.expenses (id, space_id, description, amount_cents, paid_by, recorded_by)
    values (record_id, target_space_id, clean, total_cents, payer_id, auth.uid());
  exception when unique_violation then  -- same id used in another Space at the same moment
    raise exception 'This record id was already used.';
  end;

  -- Equal shares. Leftover cents go one each to the first people in id order.
  insert into public.expense_splits (expense_id, user_id, share_cents)
  select record_id, u.id, total_cents / n + case when u.pos <= total_cents % n then 1 else 0 end
  from unnest(people) with ordinality as u(id, pos);

  return record_id;
end;
$$;

create or replace function public.record_settlement(
  record_id uuid, target_space_id uuid, payer_id uuid, receiver_id uuid, total_cents bigint)
returns uuid language plpgsql volatile security definer set search_path = ''
as $$
declare
  existing public.settlements%rowtype;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if not public.finance_is_active_member(target_space_id, auth.uid()) then
    raise exception 'You are not a member of this Space.';
  end if;
  if record_id is null then raise exception 'Missing record id.'; end if;
  if payer_id is null or receiver_id is null or payer_id = receiver_id then
    raise exception 'Choose two different people.';
  end if;
  if auth.uid() not in (payer_id, receiver_id) then
    raise exception 'Only the payer or the receiver can record a payment.';
  end if;
  if total_cents is null or total_cents < 1 then raise exception 'Amount must be at least $0.01.'; end if;

  perform public.finance_lock(target_space_id);

  select t.* into existing from public.settlements t where t.id = record_id;
  if found then
    if existing.space_id = target_space_id and existing.recorded_by = auth.uid()
       and existing.from_user = payer_id and existing.to_user = receiver_id and existing.amount_cents = total_cents then
      return record_id;
    end if;
    raise exception 'This record id was already used.';
  end if;

  -- The other person may be a former member; their remaining balance can still be settled.
  if total_cents > -public.finance_net(target_space_id, payer_id)
     or total_cents > public.finance_net(target_space_id, receiver_id) then
    raise exception 'The payment is more than the payer owes or the receiver is owed.';
  end if;

  begin
    insert into public.settlements (id, space_id, from_user, to_user, amount_cents, recorded_by)
    values (record_id, target_space_id, payer_id, receiver_id, total_cents, auth.uid());
  exception when unique_violation then
    raise exception 'This record id was already used.';
  end;
  return record_id;
end;
$$;

create or replace function public.cancel_expense(record_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  rec public.expenses%rowtype;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  select e.* into rec from public.expenses e where e.id = record_id;
  -- Same message for "missing" and "not yours to see".
  if not found or not public.finance_is_active_member(rec.space_id, auth.uid()) then
    raise exception 'Record not found.';
  end if;
  perform public.finance_lock(rec.space_id);
  select e.* into rec from public.expenses e where e.id = record_id;  -- re-read after waiting

  if not (rec.recorded_by = auth.uid()
          or (not public.finance_account_exists(rec.recorded_by)
              and public.finance_is_owner(rec.space_id, auth.uid()))) then
    raise exception 'You are not allowed to cancel this expense.';
  end if;
  if rec.canceled_at is not null then raise exception 'This expense is already canceled.'; end if;
  perform public.finance_require_cancelable(rec.space_id, rec.seq);
  update public.expenses e set canceled_by = auth.uid(), canceled_at = now() where e.id = record_id;
end;
$$;

create or replace function public.cancel_settlement(record_id uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  rec public.settlements%rowtype;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  select t.* into rec from public.settlements t where t.id = record_id;
  if not found or not public.finance_is_active_member(rec.space_id, auth.uid()) then
    raise exception 'Record not found.';
  end if;
  perform public.finance_lock(rec.space_id);
  select t.* into rec from public.settlements t where t.id = record_id;

  if not (rec.recorded_by = auth.uid()
          or (not public.finance_account_exists(rec.recorded_by)
              and (auth.uid() in (rec.from_user, rec.to_user)
                   or (not public.finance_account_exists(rec.from_user)
                       and not public.finance_account_exists(rec.to_user)
                       and public.finance_is_owner(rec.space_id, auth.uid()))))) then
    raise exception 'You are not allowed to cancel this payment.';
  end if;
  if rec.canceled_at is not null then raise exception 'This payment is already canceled.'; end if;
  perform public.finance_require_cancelable(rec.space_id, rec.seq);
  update public.settlements t set canceled_by = auth.uid(), canceled_at = now() where t.id = record_id;
end;
$$;

-- ---------------------------------------------------------------- function permissions

revoke all on function
  public.finance_lock(uuid), public.finance_account_exists(uuid), public.finance_is_active_member(uuid, uuid),
  public.finance_is_owner(uuid, uuid), public.finance_balances(uuid), public.finance_net(uuid, uuid),
  public.finance_require_cancelable(uuid, bigint), public.finance_guard_update(), public.finance_guard_delete(),
  public.finance_guard_total()
from public, anon, authenticated;

revoke all on function
  public.list_space_members(uuid), public.set_my_space_name(uuid, text), public.get_space_balances(uuid),
  public.record_expense(uuid, uuid, text, bigint, uuid, uuid[]),
  public.record_settlement(uuid, uuid, uuid, uuid, bigint),
  public.cancel_expense(uuid), public.cancel_settlement(uuid), public.finance_can_read(uuid)
from public, anon;

grant execute on function
  public.list_space_members(uuid), public.set_my_space_name(uuid, text), public.get_space_balances(uuid),
  public.record_expense(uuid, uuid, text, bigint, uuid, uuid[]),
  public.record_settlement(uuid, uuid, uuid, uuid, bigint),
  public.cancel_expense(uuid), public.cancel_settlement(uuid), public.finance_can_read(uuid)
to authenticated;

commit;
