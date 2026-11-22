-- 0002 POST-APPLY check: READ-ONLY. Run right after applying 0002. One statement, one result table (check | actual | expected | ok).
-- Paste the whole thing into the Supabase SQL Editor and run it. It writes nothing.
with fn as (
  select p.oid, p.prosrc, p.prosecdef, p.proconfig, p.proowner,
         coalesce(p.proacl, acldefault('f', p.proowner)) as acl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'join_space_with_code'
),
chk(ord, check_name, actual, expected) as (
  select 1, 'function overloads', (select count(*)::text from fn), '1'
  union all select 2, 'signature', (select string_agg(oid::regprocedure::text, ', ') from fn), 'join_space_with_code(text)'
  union all select 3, 'return type', (select string_agg(pg_get_function_result(oid), ', ') from fn), 'TABLE(space_id uuid, status text, role text)'
  union all select 4, 'body md5, CR-insensitive', (select string_agg(md5(replace(prosrc, chr(13), '')), ', ') from fn), '5cd8951cd32e5d81fca6446732ca409b'
  union all select 5, 'security definer', (select string_agg(prosecdef::text, ', ') from fn), 'true'
  union all select 6, 'search_path config', (select string_agg(array_to_string(proconfig, ';'), ', ') from fn), 'search_path=""'
  union all select 7, 'owner', (select string_agg(pg_get_userbyid(proowner), ', ') from fn), 'postgres'
  union all select 8, 'editor role can drop/create (is owner or member)', (select string_agg(pg_has_role(current_user, proowner, 'USAGE')::text, ', ') from fn), 'true'
  union all select 9, 'EXECUTE: PUBLIC', (select string_agg(exists(select 1 from aclexplode(acl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')::text, ', ') from fn), 'false'
  union all select 10, 'EXECUTE: anon', (select string_agg(has_function_privilege('anon', oid, 'EXECUTE')::text, ', ') from fn), 'false'
  union all select 11, 'EXECUTE: authenticated', (select string_agg(has_function_privilege('authenticated', oid, 'EXECUTE')::text, ', ') from fn), 'true'
  union all select 12, 'objects depending on it (pg_depend)', (select coalesce(string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), '; '), 'none') from pg_depend d join fn on d.refobjid = fn.oid where d.deptype in ('n','a')), 'none'
  union all select 13, 'other functions calling it', (select coalesce(string_agg(p.oid::regprocedure::text, '; '), 'none') from pg_proc p where p.prosrc ilike '%join_space_with_code%' and p.oid not in (select oid from fn)), 'none'
  union all select 14, 'policies/views referencing it', (select coalesce(string_agg(x, '; '), 'none') from (
        select 'policy '||tablename||'.'||policyname x from pg_policies where coalesce(qual,'')||coalesce(with_check,'') ilike '%join_space_with_code%'
        union all select 'view '||schemaname||'.'||viewname from pg_views where definition ilike '%join_space_with_code%') s), 'none'
  union all select 15, 'triggers on space_members/space_invitations', (select coalesce(string_agg(tgname, '; '), 'none') from pg_trigger where not tgisinternal and tgrelid in ('public.space_members'::regclass, 'public.space_invitations'::regclass)), 'none'
  union all select 16, 'space_members unique constraints', (select string_agg(conname||' '||pg_get_constraintdef(oid), '; ') from pg_constraint where conrelid = 'public.space_members'::regclass and contype in ('p','u')), 'space_members_pkey PRIMARY KEY (space_id, user_id)'
  union all select 17, 'space_invitations columns', (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='space_invitations'), 'id,space_id,invite_code,created_by,expires_at,max_uses,uses,revoked_at,created_at'
  union all select 18, 'migration history table', coalesce(to_regclass('supabase_migrations.schema_migrations')::text, 'absent'), 'absent (or list below)'
  union all select 19, 'migration history rows', case when to_regclass('supabase_migrations.schema_migrations') is not null
        then (query_to_xml('select version from supabase_migrations.schema_migrations order by version', false, false, ''))::text else 'n/a' end, 'n/a'
  union all select 20, 'invites: total / live / expired / revoked / exhausted', (select format('%s / %s / %s / %s / %s', count(*),
        count(*) filter (where revoked_at is null and expires_at > now() and uses < max_uses),
        count(*) filter (where revoked_at is null and expires_at <= now()),
        count(*) filter (where revoked_at is not null),
        count(*) filter (where revoked_at is null and expires_at > now() and uses >= max_uses)) from public.space_invitations), 'info'
  union all select 21, 'invites with uses > 0 (uses consumed so far)', (select format('%s invites, %s uses total', count(*) filter (where uses > 0), coalesce(sum(uses),0)) from public.space_invitations), 'info'
  union all select 22, 'spaces / members / spaces with >1 member', (select format('%s / %s / %s', (select count(*) from public.spaces), (select count(*) from public.space_members),
        (select count(*) from (select space_id from public.space_members group by space_id having count(*) > 1) m))), 'info'
  union all select 23, 'open transactions holding locks on space_invitations', (select count(*)::text from pg_locks l where l.relation = 'public.space_invitations'::regclass and l.pid <> pg_backend_pid()), 'info'
  union all select 24, 'server version', current_setting('server_version'), 'info (17.x expected)'
  union all select 25, 'session role', current_user::text, 'postgres'
)
select ord as "#", check_name, actual, expected,
       case when expected in ('info','info (17.x expected)','absent (or list below)','n/a') then '—'
            when actual = expected then 'OK' else 'CHECK' end as ok
from chk order by ord;
