# Progress

## 2026-11-21 — Coordinator setup
- All four specialists were delegated to successfully, and each returned results.
- Architect baseline is in `architect-position.md`. Workflow review is in `reviewer-position.md` (verdict: Approve with fixes, 14 findings). Earlier findings are in `backend-position.md` and `frontend-position.md`.
- The coordinator ran these checks itself:
  - `npx tsc --noEmit` fails with 10 errors in `src/lib/supabase/server.ts` and `src/middleware.ts`.
  - `npm run lint` crashes with ERR_MODULE_NOT_FOUND from `eslint.config.mjs`.
  - Comparing with line endings ignored, only `.gitignore` and `package-lock.json` differ from HEAD. `0001_foundation.sql` content is unchanged; it shows as modified only because of CRLF line endings.
- No application code, migrations or agent definitions were changed.

## Verified defects (architect CONFIRMED against code)
| Defect | Location | Severity |
|---|---|---|
| Re-join consumes an invite use | `0001_foundation.sql:124-127` | High (join milestone) |
| Admins can update any `spaces` column, incl. `created_by` | `0001:145-146,168` | High |
| `created_by ON DELETE RESTRICT` blocks account deletion | `0001:18` | High |
| Home page query: wrong column, no user filter, unused | `src/app/page.tsx:18-22` | Medium |
| Type checking broken (ssr/supabase-js mismatch) | `package.json`, `node_modules/@supabase/ssr` | Fixed in Feature #0 |
| Lint cannot start | `eslint.config.mjs:2-3` | Fixed in Feature #0 |

## 2026-11-21: Feature #0 done (tsc + lint)
- The coordinator bumped `@supabase/ssr` from ^0.6.1 to ^0.12.7 and `@supabase/supabase-js` from ^2.57.0 to ^2.114.0 (the peer range; the lock stays at 2.119.0). It added `@eslint/eslintrc` ^3.3.7 as a devDependency and rewrote `eslint.config.mjs` with FlatCompat.
- frontend-engineer removed the `any` casts in `src/app/page.tsx` and `src/app/spaces/page.tsx` (local MembershipRow types), changed `let` to `const`, and escaped apostrophes (also in `src/components/auth-form.tsx`).
- No changes were needed in `src/lib/` or `src/middleware.ts`.
- Coordinator checks: tsc exit 0; lint exit 0 with 1 intentional warning (the unused `spaces` in page.tsx, a backlog item); build exit 0.
- code-reviewer: Approve with fixes. The LOW finding (supabase-js range) is fixed. The MEDIUM finding (middleware cache headers) went to decisions P10.
- Not verified: manual runtime tests of an expired-session refresh on `/spaces` and of degraded mode without `.env.local`.

## 2026-11-21: P10 done (middleware cache headers)
- backend-engineer: `src/middleware.ts` keeps the `headers` from setAll in a per-request object and re-applies them after each response rebuild.
- Coordinator checks: the diff touches only `src/middleware.ts`; tsc 0; lint 0 (the known warning); build 0.
- code-reviewer: **Approve**, verified against the @supabase/ssr implementation (`cookies.js:323-331`). One LOW, pre-existing finding (cookies dropped across rebuilds; unreachable with getUser() only) went to the agenda.
- Not verified at runtime: the response headers on an actual token refresh.

## 2026-11-21: Production schema comparison and alignment audit (read-only)
- The PO exported the production public schema (`supabaseremote_public_schema.sql` at the repo root; the filename has a typo). `supabase/remote_public_schema.sql` is empty.
- Every 0001 object matches production.
- Production also has a grocery layer in no migration: 4 tables, 5 functions, 7 triggers and 13 policies (the coordinator first said 14; corrected by backend-engineer). The trigger `create_default_grocery_categories` fires on every Space insert.
- Supabase default privileges grant ALL on tables and EXECUTE on functions to anon/authenticated, so 0001's grants are no-ops. Only the `revoke ... from public` on `is_space_*` took effect.
- Audit: backend (`audit-backend.md`), frontend (`audit-frontend.md`), consolidated by the architect (`alignment-audit.md`), challenged by the reviewer (`alignment-audit-review.md`: Approve with fixes, 16 claims checked, 13 confirmed, 3 overstated, 0 wrong). The architect folded in the corrections (§8).
- Repo usage: auth (4 calls), `space_members` + embedded `spaces` (2 queries), `create_space`, `create_space_invite`. Grocery isn't used anywhere; the home page is a mock-up. There are no generated types.
- Latent grocery risks (no UI, no approved rules): forgeable `added_by`/`purchased_by`, a list moved across Spaces gets around the admin-only delete, purchase history only partially recorded, cross-Space category references. Not being fixed (PO scope).
- Unknowns still open: whether the dump is current, the grocery origin, CLI migration history (Q3), the auth.users trigger, and the auth settings.

## 2026-11-21: Space joining implemented locally (not applied)
- `supabase/migrations/0002_join_space_status.sql` (backend) and `src/components/spaces-client.tsx` (frontend).
- Review: Approve with fixes, then fixes applied, then follow-up Approve.
- Local tests (PGlite, Postgres 17, production dump): 37/37 behavior checks, 7/7 verification-block checks, 3/3 rollback checks. A control run without 0002 reproduces the P3 bug.
- tsc, lint and build pass.
- Not verified: real concurrency, PostgREST's anon HTTP status, browser UI, the real SQL Editor run.

## Outstanding blockers
1. **Supabase MCP not authenticated.** No agent can inspect the live DB. Fix: the PO authenticates the MCP, or runs read-only check queries in the SQL Editor.
2. **Permissions are prompt-only.** `settings.local.json` has no deny rules, and frontend-engineer has unrestricted Bash. Mitigation: the coordinator runs `git status` after each subagent run.
3. **Agent charters still describe the architect as the hub.** See the decisions log (pending PO approval).
