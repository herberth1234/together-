// Local verification of 0003 (invite reuse) on: production dump + 0001 auth trigger + 0002 (live in prod) + 0003.
// Usage: node test-0003.mjs <dump> <0001> <0002> <0003>
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";

const [dumpPath, m1Path, m2Path, m3Path] = process.argv.slice(2);
const db = new PGlite({ extensions: { pgcrypto } });
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}${c ? "" : "  " + d}`); };

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;`);
await db.exec(readFileSync(dumpPath, "utf8"));
await db.exec(`set row_security = on; set search_path = public, extensions;`);
const m1 = readFileSync(m1Path, "utf8");
await db.exec(m1.match(/drop trigger if exists on_auth_user_created[\s\S]*?handle_new_user\(\);/)[0]);
await db.exec(readFileSync(m2Path, "utf8"));

const fnInfo = `select pg_get_function_identity_arguments(p.oid) args, pg_get_function_result(p.oid) res, p.prosecdef sd,
  array_to_string(p.proconfig, ';') cfg, coalesce(p.proacl::text, '') acl, md5(replace(p.prosrc, chr(13), '')) body
  from pg_proc p where p.oid = 'public.create_space_invite(uuid)'::regprocedure`;
const before = (await db.query(fnInfo)).rows[0];

const m3 = readFileSync(m3Path, "utf8");
await db.exec(m3);
const after = (await db.query(fnInfo)).rows[0];
ok("signature unchanged", after.args === before.args, after.args);
ok("return shape unchanged", after.res === before.res, after.res);
ok("still SECURITY DEFINER with search_path=\"\"", after.sd === true && after.cfg === 'search_path=""', after.cfg);
ok("grants unchanged (no permission remediation)", after.acl === before.acl, `${before.acl} -> ${after.acl}`);
ok("body actually replaced", after.body !== before.body);
ok("uses an advisory lock", /pg_advisory_xact_lock/.test(m3));

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b", C = "00000000-0000-0000-0000-00000000000c";
await db.exec(`insert into auth.users(id,email) values ('${A}','a@x'),('${B}','b@x'),('${C}','c@x')`);
const as = async (uid, sql, params = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${uid ? JSON.stringify({ sub: uid }) : ""}', false); set role authenticated;`);
  try { return { res: await db.query(sql, params) }; } catch (e) { return { err: e }; } finally { await db.exec("reset role;"); }
};
const invite = async (uid, space) => as(uid, `select * from public.create_space_invite($1)`, [space]);
const count = async (space, usableOnly) => (await db.query(`select count(*)::int n from public.space_invitations where space_id=$1 ${usableOnly ? "and revoked_at is null and expires_at > now() and uses < max_uses" : ""}`, [space])).rows[0].n;

const space = (await as(A, `select id from public.create_space('Flat')`)).res.rows[0].id;
ok("baseline: new Space has no invitations", (await count(space)) === 0);

// Repeated clicks
const r1 = await invite(A, space); const code1 = r1.res?.rows[0]?.invite_code;
ok("first call creates an invite", !!code1 && (await count(space)) === 1, r1.err?.message);
const codes = [];
for (let i = 0; i < 5; i++) codes.push((await invite(A, space)).res?.rows[0]?.invite_code);
ok("5 repeated calls return the same code", codes.every(c => c === code1), JSON.stringify(codes));
ok("still exactly 1 invitation row after 6 calls", (await count(space)) === 1);
ok("expires_at returned and unchanged on reuse", r1.res.rows[0].expires_at && (await invite(A, space)).res.rows[0].expires_at.getTime() === r1.res.rows[0].expires_at.getTime());

// Authorization
await as(A, `select 1`); // noop
await db.exec(`insert into public.space_members(space_id,user_id,role) values ('${space}','${B}','member')`);
const rb = await invite(B, space);
ok("plain member is rejected with the existing message", rb.err?.message === "Only Space owners and admins can create invites.", rb.err?.message);
const rn = await invite("", space);
ok("signed-out caller gets 'You must be signed in.'", rn.err?.message === "You must be signed in.", rn.err?.message);
const rc = await invite(C, space);
ok("non-member is rejected", rc.err?.message === "Only Space owners and admins can create invites.", rc.err?.message);
await db.exec(`update public.space_members set role='admin' where space_id='${space}' and user_id='${B}'`);
const ra = await invite(B, space);
ok("an admin gets the SAME existing code (any admin's usable invite is reused)", ra.res?.rows[0]?.invite_code === code1, JSON.stringify(ra.res?.rows ?? ra.err?.message));

// Join still works with the reused code and does not invalidate it
const rj = await as(C, `select * from public.join_space_with_code($1)`, [code1]);
ok("join (0002) works with the reused code", rj.res?.rows[0]?.status === "joined", JSON.stringify(rj.res?.rows ?? rj.err?.message));
ok("after a join (uses=1 < 20) the same code is still returned", (await invite(A, space)).res?.rows[0]?.invite_code === code1);

// Expired -> new code
await db.exec(`update public.space_invitations set expires_at = now() - interval '1 minute' where invite_code='${code1}'`);
const code2 = (await invite(A, space)).res?.rows[0]?.invite_code;
ok("expired invite -> NEW code generated", code2 && code2 !== code1, code2);
ok("expired: total 2 rows, 1 usable", (await count(space)) === 2 && (await count(space, true)) === 1);
ok("expired: repeat call returns the new code", (await invite(A, space)).res?.rows[0]?.invite_code === code2);

// Revoked -> new code
await db.exec(`update public.space_invitations set revoked_at = now() where invite_code='${code2}'`);
const code3 = (await invite(A, space)).res?.rows[0]?.invite_code;
ok("revoked invite -> NEW code generated", code3 && code3 !== code2 && code3 !== code1, code3);
ok("revoked: repeat call returns the new code", (await invite(A, space)).res?.rows[0]?.invite_code === code3);

// Usage limit reached -> new code
await db.exec(`update public.space_invitations set uses = max_uses where invite_code='${code3}'`);
const code4 = (await invite(A, space)).res?.rows[0]?.invite_code;
ok("exhausted invite (uses = max_uses) -> NEW code generated", code4 && ![code1, code2, code3].includes(code4), code4);
ok("exhausted: 4 rows total, exactly 1 usable", (await count(space)) === 4 && (await count(space, true)) === 1);

// Expiration and usage-limit rules preserved for newly created invites
const fresh = (await db.query(`select max_uses, uses, extract(epoch from (expires_at - created_at))::int secs from public.space_invitations where invite_code=$1`, [code4])).rows[0];
ok("new invite keeps defaults: max_uses 20, uses 0, 7-day expiry", fresh.max_uses === 20 && fresh.uses === 0 && Math.abs(fresh.secs - 7 * 86400) < 5, JSON.stringify(fresh));

// Several usable invites (pre-existing duplicates) -> latest expiry wins, nothing new created
await db.exec(`insert into public.space_invitations(space_id, created_by, expires_at) values ('${space}', '${A}', now() + interval '10 days')`);
const latest = (await db.query(`select invite_code from public.space_invitations where space_id=$1 order by expires_at desc limit 1`, [space])).rows[0].invite_code;
const n5 = await count(space);
ok("with 2 usable invites, the one with the latest expiry is returned", (await invite(A, space)).res?.rows[0]?.invite_code === latest);
ok("...and no new row is created", (await count(space)) === n5);

// Invites are per Space
const space2 = (await as(A, `select id from public.create_space('Cabin')`)).res.rows[0].id;
const s2 = (await invite(A, space2)).res?.rows[0]?.invite_code;
ok("another Space gets its own code", s2 && s2 !== latest && (await count(space2)) === 1);

// Re-runnable
let rerr = null; try { await db.exec(m3); } catch (e) { rerr = e; }
ok("0003 is safe to re-run", !rerr, rerr?.message);

// Rollback recipe in the header (commented block between 'begin;' and 'commit;' lines prefixed with '--   ')
const recipe = m3.split("\n").filter(l => /^--   /.test(l)).map(l => l.slice(5)).join("\n");
const rb0 = recipe.indexOf("begin;"), rb1 = recipe.indexOf("commit;");
if (rb0 >= 0 && rb1 > rb0) {
  await db.exec(recipe.slice(rb0, rb1 + 7));
  const back = (await db.query(fnInfo)).rows[0];
  ok("rollback recipe restores the 0001 body exactly", back.body === before.body, back.body);
  ok("rollback keeps grants", back.acl === before.acl);
  await db.exec(m3);
} else ok("rollback recipe found in header", false, "no begin;/commit; block in '--   ' lines");

// Object counts unchanged (no new tables/policies/functions)
const cnt = (await db.query(`select (select count(*)::int from pg_tables where schemaname='public') t,
  (select count(*)::int from pg_policies where schemaname='public') p,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') f`)).rows[0];
ok("no other schema objects added (8 tables, 20 policies, 11 functions)", cnt.t === 8 && cnt.p === 20 && cnt.f === 11, JSON.stringify(cnt));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
