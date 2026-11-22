# SQL test harness: migration 0002 (`join_space_with_code`)

Throwaway, local-only verification used on 2026-11-21. It never connects to Supabase or production.
It runs an in-process Postgres 18.6 (PGlite 0.5.15, WebAssembly; production runs Postgres 17), loads the **production `public` schema dump**,
adds the Supabase pieces the dump doesn't contain, applies `0002_join_space_status.sql` and checks behavior.

## Files
| Script | What it checks | Result on 2026-11-21 |
|---|---|---|
| `test.mjs` | 37 behavior checks: return shape, one overload, `create_space`/grocery seed unchanged, anon EXECUTE false / authenticated true, anon → 42501, no-uid → "You must be signed in.", owner/member re-join (no use consumed, role kept), Option M (member + expired/revoked code → already_member), non-member dead/missing/empty code → the same P0001 error with no writes, `uses` ≤ `max_uses`, RLS visibility, 0002 re-runnable, object counts unchanged | **37 passed, 0 failed** |
| `verify-blocks.mjs` | Extracts the **commented** verification DO blocks from 0002 verbatim, uncomments them, substitutes real IDs and runs them: RESULT messages, nothing persisted, role restored | **7 passed, 0 failed** |
| `rollback.mjs` | Runs the rollback recipe from the 0002 header: restores the exact production function body and privileges; 0002 re-applies afterwards | **3 passed, 0 failed** |

**Control run:** `test.mjs` with a no-op file (`select 1;`) as the third argument, i.e. production as it is today. It **fails** the bug checks (re-join consumes a use, anon can execute, member with an expired code is rejected), which shows the harness detects the defect.

## Stubs added on top of the dump (Supabase platform objects)
- Roles `anon`, `authenticated`, `service_role` (nologin).
- Schema `extensions` with `pgcrypto`.
- `auth.users (id, email, raw_user_meta_data)` and `auth.uid()`, which reads `request.jwt.claims ->> 'sub'` (Supabase's definition).
- The `on_auth_user_created` trigger, taken from `0001_foundation.sql` (the public-only dump doesn't contain it).
- After loading the dump: `set row_security = on` (the dump turns it off for the session).

## Reproduce
Requirements: Node.js 18 or later, and network access for one `npm install`. No Docker or local Postgres needed.

```bash
# copy this folder somewhere outside the app (it must not join the app's package.json)
cp -r docs/coordination/archive/2026-11-21-space-joining/sqltest /tmp/sqltest && cd /tmp/sqltest
npm install                         # installs @electric-sql/pglite 0.5.15 only
R=/path/to/together-                 # repo root
node test.mjs          "$R/supabaseremote_public_schema.sql" "$R/supabase/migrations/0001_foundation.sql" "$R/supabase/migrations/0002_join_space_status.sql"
node verify-blocks.mjs "$R/supabaseremote_public_schema.sql" "$R/supabase/migrations/0001_foundation.sql" "$R/supabase/migrations/0002_join_space_status.sql"
node rollback.mjs      "$R/supabaseremote_public_schema.sql" "$R/supabase/migrations/0001_foundation.sql" "$R/supabase/migrations/0002_join_space_status.sql"
# control (expect failures): replace the third argument with a file containing `select 1;`
```
On WSL with Windows Node (`node.exe`), pass Windows paths (`wslpath -w <path>`). A trailing
`Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` line on Windows is a Node exit-time quirk, printed after the results; it doesn't affect them.

## Limits
- Single connection: **concurrency is not tested** (it was reviewed by reasoning only).
- No PostgREST: the HTTP status for anon callers isn't tested (only the SQLSTATE 42501).
- The dump date is whenever the PO ran `supabase db dump`. Re-dump before relying on these results for a later migration.

## Preflight / postflight query validation (added 2026-11-21)
`preflight-check.mjs` runs `../preflight.sql` or `../postflight.sql` against the local copy:
```bash
cp ../preflight.sql ../postflight.sql .        # the script reads the query from its own folder
PHASE=pre  Q=./preflight.sql  node preflight-check.mjs <dump> <0001> <0002>   # expect 18 OK, 0 CHECK
PHASE=post Q=./postflight.sql node preflight-check.mjs <dump> <0001> <0002>   # expect 18 OK, 0 CHECK (after 0002)
```
(With Windows `node.exe` from WSL, also set `WSLENV=PHASE:Q`.) The body checksums are CR-insensitive:
0001 body `2e8c2f17d29eb35b665bf90d139099e1`, 0002 body `5cd8951cd32e5d81fca6446732ca409b`.
- `readonly-check.mjs`: runs `../preflight.sql` and the save-definition query inside a READ ONLY transaction (and proves the guard rejects writes), checks 25 unique rows and 0 CHECK, and checks that the saved definition recreates the identical body. **8/8 passed** on 2026-11-21. Copy `../preflight.sql` next to it first.

## Migration 0003 (invite reuse), added 2026-11-22
- `test-0003.mjs <dump> <0001> <0002> <0003>`: 32 checks on the production dump with 0002 then 0003 applied. Covers repeated calls returning the same code; expired, revoked and exhausted invites producing a new code; defaults kept; authorization; joining with a reused code; latest-expiry choice; separate codes per Space; re-run; rollback; object counts. **32/32 passed.**
- `verify-blocks-0003.mjs <dump> <0001> <0002> <0003>`: runs the commented verification DO blocks from 0003 verbatim. **3/3 passed.**
- Not covered: real parallel requests (single connection); the per-Space advisory lock was reviewed by reasoning.
