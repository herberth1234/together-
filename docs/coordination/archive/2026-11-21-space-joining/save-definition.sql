-- Save the CURRENT production definition of join_space_with_code BEFORE applying 0002 (rollback source). READ-ONLY.
select pg_get_functiondef(p.oid) as current_definition,
       coalesce(p.proacl::text, 'NULL = default privileges ' || acldefault('f', p.proowner)::text) as current_acl,
       pg_get_userbyid(p.proowner) as owner
from pg_proc p where p.oid = 'public.join_space_with_code(text)'::regprocedure;
