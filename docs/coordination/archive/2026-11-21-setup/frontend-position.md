# Frontend Engineer: Formal Technical Position

**Subject:** How to organize the Supabase architecture as seen from the frontend, and how frontend types stay in sync with database contracts
**Date:** 2026-11-21
**Scope:** Read-only review. No application, database or other-agent files were changed.

> **Review context.** When this report was written, `architect-position.md`, `backend-position.md`, `reviewer-position.md` and `final-consensus.md` in `.claude/coordination/` were all **empty (0 bytes)**. So no other agent findings existed to reconcile. Section 4 therefore challenges the **charters** in `.claude/agents/*.md`, `CLAUDE.md` and `README.md`, plus one of my own earlier findings. I will not claim agreement or consensus with reports that don't exist yet. Once the other positions are written, this section must be revisited.

---

## 1. Position

The database stays the only access boundary (RLS plus security-definer RPCs, as in `CLAUDE.md`). On the frontend side, the Supabase integration should be organized around **one generated source of truth for types** and **one thin, typed data-access layer**:

1. **Generated `Database` type.** Commit it at `src/lib/supabase/database.types.ts`, regenerate it from the live schema in the same PR as every migration, and never edit it by hand.
2. **Typed client factories.** `createServerClient<Database>`, `createBrowserClient<Database>`, and the middleware client all take the generic. Then `.from()`, embedded selects and `.rpc()` names, arguments and return types are checked by `tsc`.
3. **Domain types derived, not redeclared.** A small `src/lib/types.ts` (e.g. `Space`, `SpaceRole`, `SpaceWithRole`) built with `Tables<…>` / `Database["public"]["Functions"][…]["Returns"]`. No component declares its own row shape.
4. **A shared query/RPC module**, e.g. `src/lib/queries/spaces.ts`.
   - Reads, for server pages: `listMySpaces(supabase)` with one select string, an explicit `user_id` filter, and errors returned to the caller.
   - Writes, for client components: `createSpace()`, `createSpaceInvite()`, and later `joinSpaceWithCode()`. Each one unwraps the `returns table` array once and turns PostgREST errors into a typed result.
5. **Page pattern unchanged.** The server page does auth and the initial fetch. The client component mutates through the helpers and then calls `router.refresh()`.
6. **Gate:** `npx tsc --noEmit` and `npm run lint` must both pass before any schema-dependent PR merges.

**Precondition:** the type system is currently broken at the dependency level (§2.1). Items 1–2 do nothing until that is fixed, so the fix must come first.

---

## 2. Evidence

### 2.1 Supabase types are broken today (blocking)
- `package.json`: `@supabase/ssr ^0.6.1` and `@supabase/supabase-js ^2.57.0`. Both the committed `HEAD` lockfile and the working-tree `package-lock.json` resolve to **ssr 0.6.1** and **supabase-js 2.119.0**.
- `node_modules/@supabase/ssr/dist/main/createServerClient.d.ts:2` deep-imports `GenericSchema, SupabaseClientOptions` from `@supabase/supabase-js/dist/module/lib/types`. That path **no longer exists** in 2.119.0: `dist/` now holds only `index.*`, `cors.*`, `tracing*`, `umd`. `skipLibCheck: true` (`tsconfig.json`) hides the broken import, so the overloads lose their types.
- Result: `npx tsc --noEmit` reports **10 errors**:
  ```
  src/lib/supabase/server.ts(12,14): error TS7006: Parameter 'cookiesToSet' implicitly has an 'any' type.
  src/lib/supabase/server.ts(13,39|45|52): error TS7031: Binding element 'name'|'value'|'options' implicitly has an 'any' type.
  src/middleware.ts(13,14): error TS7006: Parameter 'cookiesToSet' implicitly has an 'any' type.
  src/middleware.ts(14,33|39), (16,33|39|46): error TS7031: ...implicitly has an 'any' type.
  ```
  The same broken generic would also break any `<Database>` parameter we add.

### 2.2 Lint cannot run
- `eslint.config.mjs:2-3` imports `eslint-config-next/core-web-vitals` and `/typescript` without the `.js` extension (Next 16 flat-config style). The installed version is `eslint-config-next 15.5.29`, and ESM resolution fails:
  `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '...\node_modules\eslint-config-next\core-web-vitals' ... Did you mean to import "eslint-config-next/core-web-vitals.js"?`
- So the `@typescript-eslint/no-explicit-any` guard isn't being applied anywhere.

### 2.3 Contract drift that typed queries would have caught
| Location | Problem | Typed client would catch it? |
|---|---|---|
| `src/app/page.tsx:18-21` | `.order("created_at")` on `space_members`, which has `joined_at`, not `created_at` (`0001_foundation.sql:23-29`). PostgREST returns an error that is silently dropped (`:22`, `:24`). | Yes |
| `src/app/page.tsx:18-20` | No `.eq("user_id", …)`. Under the "Members can see Space membership" policy (`0001:153-154`) each Space comes back once per member. | No. This is semantic, so the shared `listMySpaces` helper is what fixes it. |
| `src/app/page.tsx:9,22` | The `spaces` result is **never rendered**: one wasted query per home-page load. | No. Remove it or render it. |
| `src/app/page.tsx:22`, `src/app/spaces/page.tsx:11` | `(m: any)` casts on the embedded `spaces(...)` relation | Yes, removed |
| `src/app/page.tsx:5`, `src/components/spaces-client.tsx:9` | Two separate `Space` declarations, already different (`role` only in one); `role: string` instead of `'owner'\|'admin'\|'member'` (`0001:26`) | Yes, with derived types |
| `src/components/spaces-client.tsx:27`, `:45` | `Array.isArray(data) ? data[0] : data` guesses the shape of `returns table` RPCs (`0001:83`, `:100`), which PostgREST always returns as arrays | Yes |
| `src/components/spaces-client.tsx:28` | Optimistic row built from form input and `new Date()` instead of the RPC's returned `name/description/created_at`. `useState(initialSpaces)` (`:12`) never re-syncs after `router.refresh()`. | Partly |
| `src/app/spaces/page.tsx:10` | The query `error` is ignored, so an RLS or query failure shows the "first Space" empty state | No. The helper must return errors. |

### 2.4 Database objects and how the UI uses them
- Used: `space_members` + embedded `spaces` (select), `create_space(space_name, space_description)`, `create_space_invite(target_space_id)`, `auth.getUser/signUp/signInWithPassword/signOut`.
- Not used by the UI: `profiles` (signup never passes `display_name` metadata, so `handle_new_user` at `0001:46-55` always uses the email's local part), direct `space_invitations` reads, `spaces` update/delete policies, and `join_space_with_code(code) → uuid` (`0001:113-130`).
- Roles aren't reflected in the UI: "Invite people" (`spaces-client.tsx:63`) shows for `member` rows, and the RPC then raises `'Only Space owners and admins can create invites.'` (`0001:105`), which is shown raw.

### 2.5 Degraded mode (verified, keep it)
`src/middleware.ts:8` returns early, `src/app/page.tsx:10-25` guards with `configured` plus try/catch, `src/app/spaces/page.tsx:7` redirects to `/`, and `src/lib/supabase/client.ts:6` throws a readable message that `auth-form.tsx:34` shows. Any refactor of the factories must keep these exact behaviors.

### 2.6 Working-tree note
`git diff --stat` shows 22 modified files, but `git diff --ignore-cr-at-eol --stat` leaves only `.gitignore` and `package-lock.json`. The rest is CRLF line-ending churn. A `.gitattributes` decision would keep future type-regeneration diffs reviewable.

---

## 3. Risks

### Security
- **S1: Typed helpers could be taken as authorization.** Hiding "Invite people" for members, or adding a `role` check in a helper, is **UX only**. If anyone starts treating the client-side role as an access gate (e.g. skipping an RPC role check because "the UI hides it"), that is a vulnerability. Every new privileged RPC must keep its own `is_space_admin` / owner check, as `create_space_invite` does at `0001:105`.
- **S2: Generated types expose the schema shape.** That's fine: the anon key and PostgREST already expose it. But generation must use a **read-only** path (Supabase MCP in read-only mode, Dashboard export, or a personal access token on a developer machine). It must **never** use a `service_role` key, and no key may go into repo scripts or CI env without review.
- **S3: Embedded selects under RLS.** `spaces(...)` embeds are filtered by `spaces` RLS, so a membership row whose Space isn't visible comes back with `spaces: null`. The current `flatMap` handles this. A typed helper must keep that null-handling and not use a non-null assertion.
- **S4: `join_space_with_code` (next milestone).** It increments `uses` even when the user is already a member (`0001:124-127`, `on conflict do nothing` followed by an unconditional update). Repeated joins by the same user can use up an invite. This is a backend contract question to settle **before** the UI is built (it affects copy like "already a member").

### Breakage
- **B1:** Upgrading `@supabase/ssr` may change `cookies` option typing or behavior (`getAll/setAll`) in `server.ts`, `middleware.ts` and `client.ts`. Session refresh in middleware is the most fragile path: test sign-in, refresh, sign-out and an expired session by hand afterwards.
- **B2:** Once lint works, existing code will fail it (`any` at `page.tsx:22` and `spaces/page.tsx:11`; `let configured` at `page.tsx:10` is never reassigned). The lint fix and those code fixes have to land together, or CI goes red.
- **B3:** Generated types lag behind the live DB, because migrations are pasted into the SQL Editor by hand (`CLAUDE.md`). If types are generated from migration files instead of the live schema, or the live schema has drifted, `tsc` passes while runtime fails. Nobody has yet confirmed the live schema matches `0001` (see §5).
- **B4: Email confirmation, revised.** I earlier reported that confirmation is "probably broken" because there's no `/auth/callback` route. On closer reading this is **degraded, not broken**. Supabase's verify endpoint confirms the email and then redirects to the Site URL with `?code=`. Nothing exchanges the code, so the user isn't signed in automatically, but the UI already says "Check your email… then sign in" (`auth-form.tsx:26`), and a manual sign-in works afterwards. This is **suspected, not verified**: it needs a manual test with confirmation turned on.

### Maintenance
- **M1: Ownership overlap.** `src/lib/supabase/*` belongs to backend-engineer, `src/components/*` and UI to frontend-engineer, and server data-fetching in `page.tsx` is claimed by **both** charters (`backend-engineer.md`: "You may adjust the server-side data fetch inside a page.tsx"). Without a rule, the shared query module will be edited from both sides.
- **M2:** If the helper layer grows into a repository/ORM abstraction, it hides PostgREST semantics (RLS-filtered nulls, array returns). Keep it thin: one function per query or RPC, no generic wrappers.

---

## 4. Disagreements

The other agents' reports were empty, so these are directed at the documents that define the review. Each one includes a proposed resolution.

1. **README "Working once Supabase is configured" list (`README.md`) vs. evidence.** It says the setup works but doesn't mention that `tsc` fails and lint can't start. Hackathon judges or new contributors who run the documented commands will hit failures straight away. *Resolution:* backend-engineer fixes the dependencies (§6 step 1). Until then the README should not claim a clean toolchain.
2. **Charter gap: who generates types?** The architect and backend-engineer have read-only Supabase MCP tools, but `.mcp.json` enables only `features=database,docs`. The Supabase MCP's type-generation tool sits in the `development` feature group, which isn't enabled. So **no agent can generate types today**. *Resolution:* the user decides to either (a) add `development` to the read-only MCP feature list, or (b) export types by hand from the Dashboard or CLI on their own machine. I lean towards (a) because it keeps generation read-only and repeatable, but it's the user's call. I'm not asserting it as agreed.
3. **Charter gap: who runs the gate?** Only frontend-engineer has `Bash`. The backend engineer and code reviewer are told to "ask the primary session" to run `tsc` and lint. That makes the frontend agent, or the user, the de-facto merge gate for backend changes. *Resolution:* write that down explicitly in `CLAUDE.md`, and later add CI so the gate doesn't depend on an agent being run.
4. **Overlap on `page.tsx` data fetching (M1).** *Proposed resolution:* backend-engineer owns `src/lib/supabase/database.types.ts` and `src/lib/queries/*` (the query strings and RPC calls). Frontend-engineer owns `src/lib/types.ts`'s UI-facing aliases and everything in `page.tsx` except the helper call. I expect the architect may prefer putting queries inside `page.tsx`. If so, that disagreement should be settled by the architect plan, not by whichever agent edits first.
5. **My own earlier finding (B4).** I downgrade "email confirmation probably breaks" to "degraded: no auto sign-in after confirming, needs a manual test." I'm keeping the `/auth/callback` route as a recommendation, not a blocker.

---

## 5. Dependencies (must happen before implementation)

| # | Dependency | Owner | Blocks |
|---|---|---|---|
| D1 | Align `@supabase/ssr` with `@supabase/supabase-js` 2.119 (upgrade ssr to a version that no longer deep-imports `dist/module/lib/types`), then re-run `tsc`, which must show 0 errors | backend-engineer proposes; **user approves the dependency change** | Everything typed |
| D2 | Fix `eslint.config.mjs` for `eslint-config-next 15.5.x` (`.js` subpath imports or `FlatCompat`) | backend-engineer or primary session (config file) | Lint gate |
| D3 | Confirm the live schema matches `0001_foundation.sql` (tables, columns, RPC signatures) using read-only MCP `list_tables` / `list_migrations` | architect | Trusting generated types |
| D4 | Decide how types get generated (Disagreement 2) | user | D5 |
| D5 | Generate and commit `database.types.ts`; add the `<Database>` generic to all three client creation sites | backend-engineer | Frontend refactor |
| D6 | Agree on file ownership (Disagreement 4) and the contract for `join_space_with_code`, including the re-join/`uses` behavior in S4 | architect, backend-engineer | Join-screen UI |
| D7 | Decide on line endings (`.gitattributes`) so regenerated types produce readable diffs | user | Nice to have |

Frontend work may start only after D1, D2 and D5 are done. Until then, frontend changes would be typed against `any` and prove nothing.

---

## 6. Recommendation

In order:

1. **Backend:** fix the toolchain (D1 + D2) in one small PR. Acceptance: `npx tsc --noEmit` shows 0 errors and `npm run lint` runs. Then manually test sign-in, session refresh, sign-out and degraded mode.
2. **Architect:** check the live schema against `0001` (D3), and write the `join_space_with_code` contract, settling S4.
3. **Backend:** commit generated `database.types.ts`, add the typed factories, and add `src/lib/queries/spaces.ts` with `listMySpaces`, `createSpace` and `createSpaceInvite`. These return `{ data, error }`, have explicit `user_id` filtering, and unwrap arrays once.
4. **Frontend (me), after 3:**
   - Delete the unused and incorrect home-page query (`page.tsx:17-23`) or render it through `listMySpaces`.
   - Switch `/spaces` to the helper and show a real error state when the fetch fails.
   - Replace both `Space` declarations with derived types and remove every `any`.
   - Build the optimistic row from the RPC's return value and re-sync state from props after refresh.
   - Hide "Invite people" for `member` (UX only, see S1) and add a busy state to invite.
5. **Then the next milestone:** the join-with-code screen against the agreed contract.
6. **Process rule, added to `CLAUDE.md` by the user or architect:** *"Every migration PR includes regenerated `database.types.ts`, updated helpers in `src/lib/queries/`, and passes `tsc` + lint."* Add CI for this when the team can.

---

### Agent Sign-off
- **Agent:** frontend-engineer
- **Role:** Frontend engineer: Next.js pages, React client components, TypeScript types, UX states
- **Position:** APPROVE WITH CONDITIONS (conditions: D1, D2, D3 and D5 done before any frontend type refactor; ownership per Disagreement 4 agreed)
- **Confidence:** HIGH on the toolchain and contract-drift findings (reproduced with `tsc`, `npm run lint`, and file/`node_modules` inspection). MEDIUM on live-schema parity (not verifiable without MCP access). LOW-to-MEDIUM on B4 (needs a manual test).
- **Files reviewed:** `CLAUDE.md`, `README.md`, `package.json`, `package-lock.json` (working tree and `HEAD`), `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`, `.env.example`, `.mcp.json`, `.claude/settings.local.json`, `.claude/agents/{architect,backend-engineer,code-reviewer,frontend-engineer}.md`, `.claude/coordination/*.md` (all empty at review time), `src/middleware.ts`, `src/lib/supabase/{client,server}.ts`, `src/app/{layout,page}.tsx`, `src/app/{login,signup,spaces}/page.tsx`, `src/components/{auth-form,spaces-client}.tsx`, `supabase/migrations/0001_foundation.sql`, `node_modules/@supabase/ssr/{package.json,dist/main/createServerClient.d.ts}`, `node_modules/@supabase/supabase-js/dist/` (listing)
- **Outstanding concerns:** the dependency mismatch in §2.1; lint can't run; no one is able to generate types today; live-schema parity unverified; `join_space_with_code` uses an invite slot on re-join (S4); `page.tsx` fetch ownership overlap; CRLF churn across 20 files.
- **Required approval from other agents:**
  - **backend-engineer:** D1, D2, D5, and accepting ownership of `src/lib/queries/*`.
  - **architect:** D3, D6, and a ruling on Disagreement 4.
  - **code-reviewer:** review of the D1/D2 toolchain PR and the helper-layer PR before frontend work builds on them.
  - **user:** the dependency upgrade (D1) and the type-generation method (D4).
