-- Together MVP: profiles, Spaces, memberships, invitations, and RLS.
-- Run this entire file in Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 180),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.space_members (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index if not exists space_members_user_id_idx on public.space_members(user_id);

create table if not exists public.space_invitations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  invite_code text not null unique default upper(encode(gen_random_bytes(5), 'hex')),
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days'),
  max_uses integer not null default 20 check (max_uses between 1 and 100),
  uses integer not null default 0 check (uses >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists space_invitations_code_idx on public.space_invitations(invite_code);

-- Create a profile automatically when a user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_space_member(target_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = target_space_id and sm.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_space_admin(target_space_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = target_space_id
      and sm.user_id = (select auth.uid())
      and sm.role in ('owner','admin')
  );
$$;

-- Atomic creation prevents a Space existing without its owner membership.
create or replace function public.create_space(space_name text, space_description text default null)
returns table(id uuid, name text, description text, created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare new_space public.spaces%rowtype;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  if length(trim(space_name)) not between 1 and 60 then raise exception 'Space name must be 1–60 characters.'; end if;
  insert into public.spaces(name, description, created_by)
  values (trim(space_name), nullif(trim(space_description), ''), auth.uid())
  returning * into new_space;
  insert into public.space_members(space_id, user_id, role)
  values (new_space.id, auth.uid(), 'owner');
  return query select new_space.id, new_space.name, new_space.description, new_space.created_at;
end;
$$;

create or replace function public.create_space_invite(target_space_id uuid)
returns table(invite_code text, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare new_invite public.space_invitations%rowtype;
begin
  if not public.is_space_admin(target_space_id) then raise exception 'Only Space owners and admins can create invites.'; end if;
  insert into public.space_invitations(space_id, created_by)
  values (target_space_id, auth.uid())
  returning * into new_invite;
  return query select new_invite.invite_code, new_invite.expires_at;
end;
$$;

create or replace function public.join_space_with_code(code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare invitation public.space_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  select * into invitation from public.space_invitations
  where invite_code = upper(trim(code))
    and revoked_at is null and expires_at > now() and uses < max_uses
  for update;
  if not found then raise exception 'That invite code is invalid, expired, or has reached its limit.'; end if;
  insert into public.space_members(space_id, user_id, role)
  values (invitation.space_id, auth.uid(), 'member')
  on conflict (space_id, user_id) do nothing;
  update public.space_invitations set uses = uses + 1 where id = invitation.id;
  return invitation.space_id;
end;
$$;

-- RLS is enabled on every user-facing table.
alter table public.profiles enable row level security;
alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invitations enable row level security;

create policy "Users can read their own profile" on public.profiles
for select to authenticated using (id = (select auth.uid()));
create policy "Users can update their own profile" on public.profiles
for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Members can read their Spaces" on public.spaces
for select to authenticated using (public.is_space_member(id));
create policy "Admins can update their Spaces" on public.spaces
for update to authenticated using (public.is_space_admin(id)) with check (public.is_space_admin(id));
create policy "Owners can delete their Spaces" on public.spaces
for delete to authenticated using (exists (
  select 1 from public.space_members sm
  where sm.space_id = id and sm.user_id = (select auth.uid()) and sm.role = 'owner'
));

create policy "Members can see Space membership" on public.space_members
for select to authenticated using (public.is_space_member(space_id));
-- Membership changes are performed only through carefully scoped RPC functions.
create policy "Admins can manage invitations" on public.space_invitations
for select to authenticated using (public.is_space_admin(space_id));

revoke all on function public.is_space_member(uuid) from public;
revoke all on function public.is_space_admin(uuid) from public;
grant execute on function public.is_space_member(uuid) to authenticated;
grant execute on function public.is_space_admin(uuid) to authenticated;
grant execute on function public.create_space(text,text) to authenticated;
grant execute on function public.create_space_invite(uuid) to authenticated;
grant execute on function public.join_space_with_code(text) to authenticated;

grant select, update on public.profiles to authenticated;
grant select, update, delete on public.spaces to authenticated;
grant select on public.space_members to authenticated;
grant select on public.space_invitations to authenticated;
