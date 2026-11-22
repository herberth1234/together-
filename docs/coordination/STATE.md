# STATE

What is true **now**. The coordinator is the only writer. Last updated: **2026-11-21**.
History: `PROGRESS.md`. Approved decisions: `DECISIONS.md` (referenced as A1, B4, …). Evidence: `archive/README.md`.

---

## 1. Active feature: Space joining with an invite code

**Status: complete in production; branch `feature/space-joining` awaiting PO review before merge to `main`.**

| Item | State |
|---|---|
| `0002_join_space_status.sql` | **Applied and verified in production** (PO, 2026-11-22). Anonymous calls are refused (`401 / 42501`). |
| `0003_reuse_space_invite.sql` | **Applied in production** (PO, 2026-11-22). The b1 verification passed. |
| Join UI (`spaces-client.tsx`) | Joined / already-member notices, refresh and highlight work in the browser (PO test). |
| Invite reuse (`spaces-client.tsx`) | Repeated "Invite people" clicks return the same code in the browser (PO test). Busy state; code shown on the card. |
| Local tests | 0002: 37/37, 7/7, 3/3. 0003: 32/32 plus the verification blocks 3/3. Harness: `archive/2026-11-21-space-joining/sqltest/`. |
| Not verified | Real concurrent requests (lock design reviewed only); the PO's 0002 postflight output was not shared. |

**Acceptance criteria** (from README and A1–A4): R1 submit a code on `/spaces` · R2 a non-member with a live code joins as `member`, `uses` +1, the Space is highlighted · R3 an existing member (even with an expired, revoked or exhausted code) gets "already a member", keeps their role, no use consumed · R4 a non-member with a missing or dead code gets one generic error, no writes · R5 case- and whitespace-tolerant · R6 `uses` ≤ `max_uses` · R7 signed-out users go to `/login` · R8 0001 untouched. **Follow-up scope (PO, 2026-11-22):** "Invite people" reuses the Space's usable invitation and creates one only when none is usable, safe under concurrency.

Spec and contract: `archive/2026-11-21-space-joining/architect-position.md` §3.3, §4.

**Next actions:**
1. **PO:** review `feature/space-joining` and merge into `main` when satisfied.
2. **Coordinator, after the merge:** none required for this feature.

**Rules still in force:** never apply SQL to production from a session; no `supabase db push` / `supabase migration repair` (B7). Applied migrations: 0001, 0002, 0003 (applied by hand; no CLI history table).

## 2. Blockers
1. **The Supabase MCP isn't authenticated**, so agents can't inspect the live DB. Workaround: the PO runs `supabase db dump` or read-only SQL and shares the output.
2. **Permissions are enforced only by prompts.** `settings.local.json` has no deny rules, and frontend-engineer has unrestricted Bash. Mitigation: D1 (git check after every run). Fix: P9.
3. Agent tool lists are broader than their instructions. Accepted for the MVP (C6: P9 stopped); the mitigation is D1, a git check after every run.

## 3. Open decisions (PO)
| # | Decision | Blocks |
|---|---|---|
| — | **Apply 0002 to production** (final SQL, review and tests presented on 2026-11-21) | Completing the join feature |
| P2 | Authenticate the Supabase MCP (read-only; note the OAuth scope includes `secrets:read`), or keep sharing dumps and query output by hand | Agent visibility of the live DB |
| P4 | Privilege hardening (`spaces` column grants, revoking anon/PUBLIC defaults): when | Permission remediation |
| P5 | `created_by` semantics: nullable with `set null`, or ownership transfer. **Also covers the grocery FKs** (`grocery_categories.created_by`, `grocery_lists.created_by`, `grocery_items.added_by`/`purchased_by`) | Account deletion |
| P6 | Member-management role rules (who can remove or promote whom, ownership transfer) | Member management |
| P7 | Type generation method (recommended: `npx supabase gen types typescript --linked --schema public` into one committed file) | Typed clients |
| P11 | Origin and future of the production grocery schema (kept provisionally per A6; origin under investigation) | Grocery work, baseline file |
| P12 | Capture a grocery baseline migration in the repo (must be a no-op if applied) | Repo can rebuild production |

## 4. Deferred: grocery
- **Production:** 4 tables, 5 functions, 7 triggers and 13 policies, in no migration. `create_default_grocery_categories` seeds 10 categories on every Space insert. It's kept provisionally (A6): no feature development and no changes to its production objects (A5, A6).
- **Pending:** an origin investigation (P11) and a decision on a repo baseline (P12).
- **Latent risks to resolve before any grocery UI:** forgeable `added_by`/`purchased_by`; moving a list across Spaces gets around the admin-only delete; incomplete purchase history; cross-Space category references; FKs that block user deletion (P5). Detail: `archive/2026-11-21-alignment-audit/alignment-audit.md` §2, §4.

## 5. Backlog by module
`[x]` = implemented and verified by code inspection or local tests. **(suggestion)** = proposed by an agent or the coordinator, not approved by the PO.

**0. Engineering foundation**
- [x] `npx tsc --noEmit` passes
- [x] `npm run lint` runs and passes
- [x] Middleware applies the @supabase/ssr no-cache headers
- [x] Live schema compared with `0001_foundation.sql` (via `supabase db dump`; 0001 objects match)
- [ ] (suggestion) Middleware keeps cookies from earlier setAll calls across rebuilds (LOW, pre-existing, unreachable today)
- [ ] Generated `database.types.ts` + typed clients (P7; recommended after join)
- [ ] (suggestion) `.gitattributes` to stop CRLF churn
- [ ] Repo represents the production grocery schema (P12)
- [ ] Investigate the origin of the grocery schema (P11)
- [ ] Update CLAUDE.md (grants are no-ops, the CLI is linked, the grocery layer); gitignore `supabase/.temp/`; move the dump file into a known location
- [ ] RLS / role-boundary tests (README "before production")

**1. Auth & session**
- [x] Email/password signup and login · [x] Session refresh in middleware · [x] Degraded mode without env vars
- [ ] (suggestion) `/auth/callback` route for auto sign-in after email confirmation

**2. Profiles**
- [x] Profile row created on signup (trigger)
- [ ] (suggestion) Co-members can see each other's display names (needed for a member list)

**3. Spaces**
- [x] Authenticated Spaces page · [x] Create a Space · [x] Creator becomes owner · [x] RLS restricts Space data to members
- [ ] Space deletion UI (owner only)
- [ ] Fix the home page Spaces query (`src/app/page.tsx:21-24`: wrong order column, no user filter, result unused)

**4. Invitations & joining** ← active
- [x] Owners/admins create and copy an invite code
- [x] Join a Space with an invite code (0002 + UI, live 2026-11-22)
- [x] Re-join by an existing member (even with an expired code): no use consumed, role kept, recognized, `/spaces` with the Space highlighted (A1–A3)
- [x] "Invite people" reuses the Space's usable invitation; a new one only when none is usable (0003, live 2026-11-22)
- [ ] (suggestion) Hide "Invite people" for plain members (UX only; the server already rejects them)
- [ ] (suggestion, cosmetic) `tabIndex={-1}` on every Space card shows an outline on click (`spaces-client.tsx:155`)

**5. Member management**
- [ ] Member removal · [ ] Role management
- [ ] (suggestion) Leave Space, transfer ownership, last-owner guard, revoke invite

**6. Shopping lists** (production schema exists, kept provisionally; no development until the PO approves)
- [ ] (suggestion) Fix the latent grocery policy gaps before any grocery UI
- [ ] Shared shopping lists · [ ] Realtime sync between members

**7. Expenses**
- [ ] Expense splitting · [ ] Settlement

**8. AI recipes**
- [ ] AI photo/recipe workflow

**Later** (README "not implemented yet")
- [ ] Push notifications · [ ] Recurring bills · [ ] Native mobile builds

## 6. Unknowns
- Whether the production dump is still current, and who created the grocery schema.
- CLI migration history (whether `supabase_migrations.schema_migrations` exists).
- The `auth.users` signup trigger and the `pgcrypto` schema (outside the public dump).
- Supabase Auth settings: email confirmation, Site URL, redirect URLs, minimum password length.
- 8 `npm audit` advisories (7 moderate, 1 high) in existing packages, not yet assessed.
