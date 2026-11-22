// Runs the commented verification blocks from 0002 (uncommented verbatim) against a local copy.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";

const [dumpPath, m1Path, m2Path] = process.argv.slice(2);
const db = new PGlite({ extensions: { pgcrypto } });
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n} ${c ? "" : d}`); };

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
const m2 = readFileSync(m2Path, "utf8");
await db.exec(m2);

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b";
await db.exec(`insert into auth.users(id,email) values ('${A}','a@x.test'),('${B}','b@x.test')`);
await db.exec(`select set_config('request.jwt.claims','{"sub":"${A}"}',false); set role authenticated;`);
const space = (await db.query(`select id from public.create_space('Flat 4B')`)).rows[0].id;
const code = (await db.query(`select invite_code from public.create_space_invite($1)`, [space])).rows[0].invite_code;
await db.exec(`reset role; select set_config('request.jwt.claims','',false);`);

// Extract commented DO blocks verbatim and uncomment them.
const blocks = [...m2.matchAll(/^-- do \$\$\n[\s\S]*?^-- \$\$;$/gm)].map(m => m[0].split("\n").map(l => l.replace(/^-- ?/, "")).join("\n"));
ok("found 3 DO blocks in the file", blocks.length === 3, String(blocks.length));
const sub = s => s.replaceAll("<INVITE_CODE>", code).replaceAll("<OWNER_USER_ID>", A).replaceAll("<OTHER_USER_ID>", B);
const run = async s => { try { await db.exec(sub(s)); return "NO ERROR RAISED"; } catch (e) { return e.message; } };
const state = async () => (await db.query(`select (select uses from public.space_invitations where invite_code=$1) u,
  (select count(*)::int from public.space_members where space_id=$2) m, current_user cu`, [code, space])).rows[0];

const s0 = await state();
const r1 = await run(blocks[0]); console.log("  b1 ->", r1);
ok("b1 owner: RESULT already_member/owner, uses unchanged", /^RESULT: status=already_member role=owner uses_before=0 uses_after=0/.test(r1));
const r2 = await run(blocks[1]); console.log("  b2 ->", r2);
ok("b2 non-member: RESULT joined/member, uses +1, member_rows=1", /^RESULT: status=joined role=member uses_before=0 uses_after=1 member_rows=1/.test(r2));
const r3 = await run(blocks[2]); console.log("  b3 ->", r3);
ok("b3 invalid: RESULT generic error", r3.startsWith('RESULT: error="That invite code is invalid, expired, or has reached its limit."'));
const s1 = await state();
ok("nothing persisted after all blocks (uses, members)", s1.u === s0.u && s1.m === s0.m, JSON.stringify({ s0, s1 }));
ok("session role restored to superuser after blocks", s1.cu === "postgres", s1.cu);

const pa = (await db.query(`select has_function_privilege('anon','public.join_space_with_code(text)','execute') a,
  has_function_privilege('authenticated','public.join_space_with_code(text)','execute') u`)).rows[0];
ok("(a) privilege check -> anon false / authenticated true", pa.a === false && pa.u === true);

// Rollback recipe from the header: extract and run, expect the 0001 function back.
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
