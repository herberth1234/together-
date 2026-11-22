# PROGRESS

Completed milestones and significant engineering changes, oldest first. The coordinator is the only writer.
Current state and open work: `STATE.md`. Decisions: `DECISIONS.md`. Evidence: `archive/` (index in `archive/README.md`).

---

## 2026-11-21 · Coordinator established
- All four specialists (architect, backend-engineer, frontend-engineer, code-reviewer) took a delegated task and returned results.
- **Limitations found:**
  - The Supabase MCP isn't authenticated, so no agent can see the live DB.
  - Only the coordinator and frontend-engineer have Bash.
  - Agent ownership rules are enforced only by their prompts; `settings.local.json` has no deny rules.
- The reviewer's workflow review gave **Approve with fixes** (14 findings: approval relay, prompt-only permissions, unverified "done" claims, architect-as-hub charter conflicts, ownership gaps). That report's file was later overwritten in the same session by subsequent reviews; its findings carried forward into decisions C2, D1–D3 and D7 and open decisions P8/P9.
- **Coordinator baseline checks:**
  - `tsc` failed with 10 errors.
  - Lint crashed (ERR_MODULE_NOT_FOUND).
  - `0001_foundation.sql` showed as modified only because of CRLF line endings; its content was unchanged.
- **Defects confirmed against the code** by the architect and the earlier position reports:
  - Re-join consumes an invite use (`0001:124-127`).
  - Admins can update any `spaces` column, including `created_by` (`0001:145-146,168`).
  - `created_by ON DELETE RESTRICT` blocks account deletion (`0001:18`).
  - The home page query is broken (`src/app/page.tsx:18-22`).
  - Type checking is broken.
  - Lint can't start.
- Evidence: `archive/2026-11-21-setup/backend-position.md`, `archive/2026-11-21-setup/frontend-position.md`.

## 2026-11-21 · Feature #0: tsc + lint repaired (B1)
- **Coordinator:**
  - `@supabase/ssr` ^0.6.1 → ^0.12.7.
  - `@supabase/supabase-js` range ^2.57.0 → ^2.114.0 (the lock stays at 2.119.0).
  - Added the `@eslint/eslintrc` ^3.3.7 devDependency.
  - Rewrote `eslint.config.mjs` with FlatCompat.
- **frontend-engineer:**
  - Removed `any` casts in `src/app/page.tsx` and `src/app/spaces/page.tsx` (local MembershipRow types).
  - Changed `let` to `const`.
  - Escaped apostrophes (also in `src/components/auth-form.tsx`).
- No changes were needed in `src/lib/` or `src/middleware.ts`.
- **Checks:** tsc 0, lint 0 (one intentional warning: the unused `spaces` in page.tsx), build 0.
- **Review:** Approve with fixes. The LOW finding (supabase-js range) was fixed; the MEDIUM finding (cache headers) became P10.
- **Not verified:** a manual expired-session refresh on `/spaces`, and degraded mode without `.env.local`.

## 2026-11-21 · P10: middleware forwards @supabase/ssr cache headers (B2)
- backend-engineer: `src/middleware.ts` keeps the `headers` argument of setAll in a per-request object and re-applies it after each response rebuild.
- **Checks:** the diff touches only the middleware; tsc 0, lint 0, build 0.
- **Review:** Approve, verified against @supabase/ssr `cookies.js:323-331`. One pre-existing LOW finding (cookies dropped across rebuilds; unreachable with getUser() only) went to the backlog.
- **Not verified at runtime:** the headers on a real token refresh.

## 2026-11-21 · Production schema compared with migration 0001 (read-only)
- The PO exported `supabase db dump --remote --schema public`. It is `supabaseremote_public_schema.sql` at the repo root; the filename is missing a slash. `supabase/remote_public_schema.sql` was empty.
- All 0001 objects match production.
- **Extra in production, in no migration:** a grocery layer of 4 tables, 5 functions, 7 triggers and 13 policies. The coordinator first reported 14 policies; backend-engineer corrected it.
- **Permissions:** Supabase default privileges grant ALL on tables and EXECUTE on functions to anon/authenticated, so 0001's grants are no-ops. Only the `revoke … from public` on `is_space_*` took effect.

## 2026-11-21 · Repository-to-production alignment audit (read-only)
- **Process:** backend contract audit and frontend dependency trace, consolidated by the architect, challenged by the reviewer (Approve with fixes: 16 claims checked, 13 confirmed, 3 overstated, 0 wrong). The architect folded the corrections into its report (§8).
- **Repo usage:** auth (4 calls), `space_members` + embedded `spaces` (2 queries), `create_space`, `create_space_invite`. The grocery layer is unused, the home page is a mock-up, and there are no generated types.
- **The grocery seed trigger** fires on every `create_space`. It can't roll back Space creation today; it could only fail under FORCE RLS if `postgres` lacked BYPASSRLS.
- **Latent grocery risks** (no UI, no approved rules):
  - forgeable `added_by` / `purchased_by`;
  - moving a list to another Space gets around the admin-only delete;
  - incomplete purchase history;
  - cross-Space category references;
  - user deletion blocked by four grocery FKs plus `spaces.created_by`.
- **Resolved:** the join migration stays `0002`. The coordinator's earlier "0003" suggestion was withdrawn.
- Evidence: `archive/2026-11-21-alignment-audit/` (consolidated report, review, backend and frontend audits).

## 2026-11-21 · Space joining implemented and reviewed locally (not applied)
- **Plan:** the architect's plan was challenged by the reviewer (Approve with fixes, amendments 1–4), then approved by the PO (A1–A4, B4–B6).
- **backend-engineer:** `supabase/migrations/0002_join_space_status.sql`:
  - drops and recreates `join_space_with_code` returning `table(space_id, status, role)`;
  - checks membership first (A2);
  - increments `uses` only on an actual insert;
  - revokes EXECUTE from public and anon;
  - the header contains the rollback recipe; the verification DO blocks are commented out.
- **frontend-engineer:** `src/components/spaces-client.tsx`:
  - a join form with its own busy flag;
  - the list renders from props, so it updates after `router.refresh()`;
  - a joined / already-a-member notice with highlight, scroll and focus;
  - 42501/401 or "You must be signed in." redirects to `/login`;
  - an unexpected result shape triggers a refresh and a "couldn't confirm" message.
- **Code review:** Approve with fixes (M1: verification output invisible and unsafe; M2: UI deployed before the migration; L1: focus). All three were fixed; the follow-up review was **Approve**.
- **Local tests** (PGlite 0.5.15 = Postgres 18.6; production runs 17, production dump):
  - behavior: 37/37;
  - verification blocks run verbatim: 7/7;
  - rollback recipe: 3/3;
  - a control run without 0002 reproduces the bug.
- **Checks:** tsc 0, lint 0 (known warning), build 0.
- **Not verified:** real concurrency, PostgREST's HTTP status for anon, the browser UI, and a run in the real SQL Editor.
- Evidence: `archive/2026-11-21-space-joining/` (plan, plan review, implementation review, `sqltest/` harness).

## 2026-11-21 · Coordination records consolidated (C3)
- 14 working files were reduced to `STATE.md`, `DECISIONS.md` and `PROGRESS.md`, plus `archive/`. Moved files kept their names and were verified byte-identical by SHA-256.
- The four pre-consolidation records are kept verbatim in `archive/2026-11-21-pre-consolidation-snapshot/`.
- The empty `final-consensus.md` was deleted.
- The SQL test harness was copied from the session scratchpad into the archive, with a reproduction README.
- Startup rules for coordinator sessions were added to the root `CLAUDE.md`.

## 2026-11-21 · Dev server incident: `Cannot find module './571.js'` (fixed)
- **Root cause (reviewer CONFIRMED):** the coordinator ran `npm run build` several times while the PO's `next dev` (running since 16:39) was using the same `.next`.
  - `next build` wipes `distDir` (except `cache`) and writes production chunks to `server/chunks/` (`next/dist/build/index.js:527-528`, `webpack-config.js:1021-1029`).
  - The dev server's cached dev runtime then looked for production chunk 571 at `./571.js`.
  - No config or dependency change caused it.
- **Fix:** stopped the Next processes, deleted only `.next`, restarted `npm run dev`. `/`, `/login`, `/signup` return 200 with the expected content; `/spaces` returns 307 to `/login` when signed out.
- **Prevention:** convention D9.
- **No source, config, migration or database changes.**

## 2026-11-21 · 0002 production preflight passed; migration committed (not applied)
- **PO ran `archive/2026-11-21-space-joining/preflight.sql` in production.** All expected checks were OK. The body md5 matches 0001, the owner is postgres, PUBLIC/anon/authenticated have EXECUTE, there are no dependents, the history table is absent, and it's PG 17.11. Info: 3 invites / 4 uses; 4 Spaces / 7 members / 3 shared.
- **Preflight query validated locally:** inside a READ ONLY transaction (a guard check proved writes are rejected); 25 unique rows; 0 CHECK.
- **Commit `dfaae07`** on new branch `feature/space-joining`: only `supabase/migrations/0002_join_space_status.sql`, blob sha256 `c1c699e1…` (identical to the reviewed file). Tests re-run on the committed content: 37/37, 7/7, 3/3, postflight 18/0. Not pushed.
- **Production unchanged:** an anonymous probe after the commit still returns `P0001 "You must be signed in."`, i.e. the old function.

## 2026-11-21 · Coordination docs moved to `docs/coordination/` (C5)
- Copied `.claude/coordination/` to `docs/coordination/` (a plain `mv` was refused by a Windows file lock). All 27 files were verified byte-identical by SHA-256 before the original was removed.
- **References updated:** `CLAUDE.md` (Coordination section rewritten as shared and tool-agnostic), `.claude/agents/architect.md` (path; `progress.md`/`decisions.md` → `PROGRESS.md`/`DECISIONS.md`), `.claude/agents/code-reviewer.md` (path), DECISIONS C3, and the sqltest README reproduction path.
- Archived reports are kept verbatim; their old-path mentions are historical.
- Not staged or committed.

## 2026-11-22 · P8: agent definitions aligned with CLAUDE.md (approved, C6)
- All four `.claude/agents/*.md` got the same "Coordination" section: read STATE.md and DECISIONS.md before substantial work (PROGRESS.md for history); only the coordinator writes the three files and records approvals; findings go to the coordinator; a report file only at a coordinator-named path under `docs/coordination/archive/`; hand-offs go through the coordinator.
- Removed obsolete destinations and nonexistent files (`blockers.md`, `final-consensus.md`, `architect-position.md`, `reviewer-position.md`, the architect's ownership of PROGRESS/DECISIONS) and every "through the architect" / "primary session" routing.
- Technical sections and frontmatter (`name`, `tools`, `model`) are unchanged. `CLAUDE.md`: two sentences updated to drop the legacy-name note.
- Remaining: tool lists still allow wider writes than the text (P9).
- Not staged or committed.

## 2026-11-22 · Space joining complete in production
- **The PO applied 0002 and 0003** in the SQL Editor. The b1 verification passed; the anonymous probe returns `401 / 42501`.
- **Browser tests (PO):** new-member join; already-member recognition; repeated "Invite people" clicks return the same code.
- **0003 (invite reuse):** `create_space_invite` keeps its signature and grants. A per-Space `pg_advisory_xact_lock` serializes calls; it returns the newest usable invite (not revoked, not expired, uses < max_uses) and inserts only when none exists.
- **Invite UI:** a per-Space busy state plus an in-flight guard; the code and its expiry shown on the card; signed-out users sent to `/login`.
- **Local tests:** 32/32 for 0003 (repeats, expiry/revocation/exhaustion, defaults, authorization, join with a reused code, re-run, rollback) plus its verification blocks 3/3. Real parallel requests were not testable locally.
