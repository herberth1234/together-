// Local, throwaway verification of 0002 against the production public-schema dump.
// Usage: node test.mjs <dump.sql> <0001.sql> <0002.sql>
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";

const [dumpPath, m1Path, m2Path] = process.argv.slice(2);
const db = new PGlite({ extensions: { pgcrypto } });
let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name} ${detail}`); }
};

// --- Supabase platform pieces that a public-schema dump does not contain ---
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'sub', '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
`);

// --- Production schema (exact dump) ---
await db.exec(readFileSync(dumpPath, "utf8"));
// The dump sets session-level row_security=off and search_path=''; restore normal client settings.
await db.exec(`set row_security = on; set search_path = public, extensions;`);
// Signup trigger lives on auth.users (not in the public dump); take it from 0001.
const m1 = readFileSync(m1Path, "utf8");
const trig = m1.match(/drop trigger if exists on_auth_user_created[\s\S]*?handle_new_user\(\);/)[0];
await db.exec(trig);

const before = await db.query(`select pg_get_function_result('public.join_space_with_code(text)'::regprocedure) r`);
ok("baseline: production join_space_with_code returns uuid", before.rows[0].r === "uuid");

// --- Apply 0002 ---
const m2 = readFileSync(m2Path, "utf8");
await db.exec(m2);
const after = await db.query(`select pg_get_function_result('public.join_space_with_code(text)'::regprocedure) r,
  (select count(*) from pg_proc where proname='join_space_with_code')::int n`);
ok("0002 applied: new return shape", /space_id uuid, status text, role text/.test(after.rows[0].r), after.rows[0].r);
ok("0002 applied: exactly one overload", after.rows[0].n === 1);

// --- Users ---
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b",
      C = "00000000-0000-0000-0000-00000000000c";
await db.exec(`insert into auth.users(id,email) values ('${A}','a@x.test'),('${B}','b@x.test'),('${C}','c@x.test')`);
ok("signup trigger creates profiles", (await db.query(`select count(*)::int n from public.profiles`)).rows[0].n === 3);

const as = async (uid, sql, params = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""}', false); set role ${uid === "anon" ? "anon" : "authenticated"};`);
  try { return { res: await db.query(sql, params) }; }
  catch (e) { return { err: e }; }
  finally { await db.exec(`reset role;`); }
};
const asAnon = async (sql, params = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '', false); set role anon;`);
  try { return { res: await db.query(sql, params) }; } catch (e) { return { err: e }; } finally { await db.exec(`reset role;`); }
};
const uses = async (code) => (await db.query(`select uses from public.space_invitations where invite_code=$1`, [code])).rows[0].uses;
const isMember = async (space, uid) => (await db.query(`select role from public.space_members where space_id=$1 and user_id=$2`, [space, uid])).rows[0]?.role ?? null;
const ERR = "That invite code is invalid, expired, or has reached its limit.";

// --- Existing flow: create_space (grocery seed trigger fires) ---
const cs = await as(A, `select * from public.create_space('Flat 4B', 'test')`);
ok("create_space still works with production grocery trigger", !cs.err && cs.res.rows.length === 1, cs.err?.message);
const space = cs.res.rows[0].id;
ok("grocery trigger seeded 10 categories (existing prod behavior)",
  (await db.query(`select count(*)::int n from public.grocery_categories where space_id=$1`, [space])).rows[0].n === 10);
const inv = await as(A, `select * from public.create_space_invite($1)`, [space]);
const code = inv.res.rows[0].invite_code;
ok("create_space_invite still works", !!code);

// --- Privileges ---
const pr = await db.query(`select has_function_privilege('anon','public.join_space_with_code(text)','execute') a,
  has_function_privilege('authenticated','public.join_space_with_code(text)','execute') u`);
ok("anon cannot execute (amendment 2)", pr.rows[0].a === false);
ok("authenticated can execute", pr.rows[0].u === true);
const an = await asAnon(`select * from public.join_space_with_code($1)`, [code]);
ok("anon call -> 42501 permission denied (amendment 1 path)", an.err?.code === "42501", an.err?.code + " " + an.err?.message);
const nc = await as("", `select * from public.join_space_with_code($1)`, [code]);
ok("authenticated w/o user -> 'You must be signed in.'", nc.err?.message === "You must be signed in.", nc.err?.message);

// --- R3: owner re-entering own code ---
let r = await as(A, `select * from public.join_space_with_code($1)`, [code]);
ok("owner own code -> already_member/owner", r.res?.rows[0]?.status === "already_member" && r.res.rows[0].role === "owner", JSON.stringify(r.res?.rows ?? r.err?.message));
ok("owner own code -> no use consumed", (await uses(code)) === 0);

// --- R2 + R5: new member, messy input ---
r = await as(B, `select * from public.join_space_with_code($1)`, ["  " + code.toLowerCase() + " "]);
ok("non-member, lowercase+spaces -> joined/member", r.res?.rows[0]?.status === "joined" && r.res.rows[0].role === "member" && r.res.rows[0].space_id === space, JSON.stringify(r.res?.rows ?? r.err?.message));
ok("join consumed exactly one use", (await uses(code)) === 1);
ok("membership row created as member", (await isMember(space, B)) === "member");

// --- R3: re-join ---
r = await as(B, `select * from public.join_space_with_code($1)`, [code]);
ok("re-join -> already_member/member", r.res?.rows[0]?.status === "already_member" && r.res.rows[0].role === "member");
ok("re-join -> no use consumed (the P3 bug is fixed)", (await uses(code)) === 1);

// --- Role retained for admins ---
await db.exec(`update public.space_members set role='admin' where space_id='${space}' and user_id='${B}'`);
r = await as(B, `select * from public.join_space_with_code($1)`, [code]);
ok("admin re-join keeps role admin", r.res?.rows[0]?.role === "admin" && (await isMember(space, B)) === "admin");
await db.exec(`update public.space_members set role='member' where space_id='${space}' and user_id='${B}'`);

// --- Option M: existing member with expired / revoked / exhausted code ---
await db.exec(`update public.space_invitations set expires_at = now() - interval '1 day' where invite_code='${code}'`);
r = await as(B, `select * from public.join_space_with_code($1)`, [code]);
ok("member + EXPIRED code -> already_member (PO Q3)", r.res?.rows[0]?.status === "already_member", JSON.stringify(r.res?.rows ?? r.err?.message));
ok("member + expired code -> no use consumed", (await uses(code)) === 1);

// --- R4: non-member with dead codes ---
r = await as(C, `select * from public.join_space_with_code($1)`, [code]);
ok("non-member + expired -> generic error", r.err?.message === ERR, r.err?.message);
ok("non-member + expired -> no membership, no use", (await isMember(space, C)) === null && (await uses(code)) === 1);

await db.exec(`update public.space_invitations set expires_at = now() + interval '1 day', revoked_at = now() where invite_code='${code}'`);
r = await as(C, `select * from public.join_space_with_code($1)`, [code]);
ok("non-member + revoked -> generic error", r.err?.message === ERR, r.err?.message);
r = await as(B, `select * from public.join_space_with_code($1)`, [code]);
ok("member + revoked -> already_member", r.res?.rows[0]?.status === "already_member");

await db.exec(`update public.space_invitations set revoked_at = null, max_uses = 1 where invite_code='${code}'`);
r = await as(C, `select * from public.join_space_with_code($1)`, [code]);
ok("non-member + exhausted (uses=max_uses) -> generic error", r.err?.message === ERR, r.err?.message);
ok("exhausted: uses never exceeds max_uses", (await uses(code)) === 1);

r = await as(C, `select * from public.join_space_with_code($1)`, ["NOPE000000"]);
ok("nonexistent code -> same generic error (no enumeration oracle)", r.err?.message === ERR, r.err?.message);
r = await as(C, `select * from public.join_space_with_code($1)`, [""]);
ok("empty code -> same generic error", r.err?.message === ERR, r.err?.message);

// --- Errors are P0001 ---
ok("errors raised as SQLSTATE P0001", r.err?.code === "P0001", r.err?.code);

// --- RLS: joined member sees the Space through the page's query ---
r = await as(B, `select sm.role, s.id, s.name from public.space_members sm join public.spaces s on s.id = sm.space_id where sm.user_id = $1`, [B]);
ok("RLS: new member can read the Space (spaces/page.tsx query)", r.res?.rows.length === 1 && r.res.rows[0].id === space, JSON.stringify(r.err?.message));
r = await as(C, `select count(*)::int n from public.spaces`);
ok("RLS: non-member still cannot read the Space", r.res?.rows[0].n === 0);

// --- Second Space via a fresh invite, max_uses respected across users ---
await db.exec(`update public.space_invitations set max_uses = 2 where invite_code='${code}'`);
r = await as(C, `select * from public.join_space_with_code($1)`, [code]);
ok("second non-member joins while uses<max_uses", r.res?.rows[0]?.status === "joined" && (await uses(code)) === 2);
const D = "00000000-0000-0000-0000-00000000000d";
await db.exec(`insert into auth.users(id,email) values ('${D}','d@x.test')`);
r = await as(D, `select * from public.join_space_with_code($1)`, [code]);
ok("third user blocked once uses=max_uses", r.err?.message === ERR && (await uses(code)) === 2);

// --- Idempotency: re-run 0002 ---
let rerunErr = null;
try { await db.exec(m2); } catch (e) { rerunErr = e; }
ok("0002 is safe to re-run", !rerunErr, rerunErr?.message);
const pr2 = await db.query(`select has_function_privilege('anon','public.join_space_with_code(text)','execute') a,
  has_function_privilege('authenticated','public.join_space_with_code(text)','execute') u`);
ok("grants still correct after re-run", pr2.rows[0].a === false && pr2.rows[0].u === true);

// --- Nothing else changed: object counts match the dump ---
const cnt = await db.query(`select
  (select count(*)::int from pg_tables where schemaname='public') t,
  (select count(*)::int from pg_policies where schemaname='public') p,
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') f`);
ok("no other schema objects changed (8 tables, 20 policies, 11 functions)",
  cnt.rows[0].t === 8 && cnt.rows[0].p === 20 && cnt.rows[0].f === 11, JSON.stringify(cnt.rows[0]));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
