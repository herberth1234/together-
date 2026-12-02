# STATE

What is true **now**. The coordinator is the only writer. Last updated: **2026-12-02**.
History: `PROGRESS.md`. Approved decisions: `DECISIONS.md` (referenced as A1, B4, …). Evidence: `archive/README.md`.

---

## 1. Current status

**Space joining: complete, live in production, merged to `main`** (`d8fda33`). Migrations 0002 and 0003 are applied.

**Grocery list: complete, merged to `main`** (`779eea4`, commit `a7aa83f`). The PO approved it, "overriding A6 only for this limited implementation". It uses the existing production grocery tables, unchanged. The PO's two-account browser test passed. Accepted for now: re-checking an item adds another history row.

**Expense splitting (Phase 3): complete, merged to `main`** (`d4cf095`, commit `2459386`). Migration 0004 is applied in production.

| Item | State |
|---|---|
| What it does | Add an expense, choose the payer, split equally, balances, who owes whom, partial or full payments, history, cancel own mistakes, a name per Space. Both features open from the Space card |
| Migration | `0004_expenses.sql`. The PO ran it on 2026-12-02 and reported that both checks after it matched. Independent review: approved as written |
| Tests | Database 279/279, and 282/282 on the November 21 schema copy (`supabase/tests/0004/`). Three-person browser test on a local database: 53/53. Build, tsc and lint pass |
| Live test | The PO's three-account test on the live app passed (reported 2026-12-02) |
| Next | Presentation. Use a fresh Space: one with money records can't be deleted |

**PO decisions for Phase 3 (2026-12-02):** USD only · simplified debts · any member can record an expense · only the payer or receiver can record a payment · records are canceled, never deleted · names are chosen per Space and never come from emails · a Space with money records can't be deleted · this is a school demo, so account-deletion cleanup waits for a later 0005.

**Known limits:** older links (`spaces.created_by` and four grocery columns) stop most active users from deleting their accounts. With money records, a Space's creator also can't delete the Space first. If no owner is left, some records can't be canceled.

**Rules still in force:** never apply SQL to production from a session; no `supabase db push` / `supabase migration repair` (B7). Applied migrations: 0001, 0002, 0003, 0004 (by hand; no CLI history table).

## 2. Blockers
1. **The Supabase MCP isn't authenticated**, so agents can't inspect the live DB. Workaround: the PO runs `supabase db dump` or read-only SQL and shares the output.
2. **Permissions are enforced only by prompts.** `settings.local.json` has no deny rules, and frontend-engineer has unrestricted Bash. Mitigation: D1 (git check after every run). P9 was stopped (C6).
3. Agent tool lists are broader than their instructions. Accepted for the MVP (C6: P9 stopped); the mitigation is D1, a git check after every run.

## 3. Open decisions (PO)
| # | Decision | Blocks |
|---|---|---|
| P2 | Authenticate the Supabase MCP (read-only; note the OAuth scope includes `secrets:read`), or keep sharing dumps and query output by hand | Agent visibility of the live DB |
| P4 | Privilege hardening (`spaces` column grants, revoking anon/PUBLIC defaults): when | Permission remediation |
| P5 | `created_by` semantics: nullable with `set null`, or ownership transfer. **Also covers the grocery FKs** (`grocery_categories.created_by`, `grocery_lists.created_by`, `grocery_items.added_by`/`purchased_by`) | Account deletion (planned as 0005) |
| P6 | Member-management role rules (who can remove or promote whom, ownership transfer) | Member management |
| P7 | Type generation method (recommended: `npx supabase gen types typescript --linked --schema public` into one committed file) | Typed clients |
| P11 | Origin and future of the production grocery schema (kept provisionally per A6; origin under investigation) | Grocery work, baseline file |
| P12 | Capture a grocery baseline migration in the repo (must be a no-op if applied) | Repo can rebuild production |

## 4. Grocery: what remains
- **Production:** 4 tables, 5 functions, 7 triggers and 13 policies, in no migration. `create_default_grocery_categories` seeds 10 categories on every Space insert. It's kept provisionally (A6). The MVP uses it unchanged; changes to its production objects still need approval.
- **Pending:** an origin investigation (P11) and a decision on a repo baseline (P12).
- **Open risks (accepted for the MVP; fix before launch):** forgeable `added_by`/`purchased_by`; moving a list across Spaces gets around the admin-only delete; incomplete purchase history; cross-Space category references; FKs that block user deletion (P5). Detail: `archive/2026-11-21-alignment-audit/alignment-audit.md` §2, §4.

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

**4. Invitations & joining**
- [x] Owners/admins create and copy an invite code
- [x] Join a Space with an invite code (0002 + UI, live 2026-11-22)
- [x] Re-join by an existing member (even with an expired code): no use consumed, role kept, recognized, `/spaces` with the Space highlighted (A1–A3)
- [x] "Invite people" reuses the Space's usable invitation; a new one only when none is usable (0003, live 2026-11-22)
- [ ] (suggestion) Hide "Invite people" for plain members (UX only; the server already rejects them)
- [ ] (suggestion, cosmetic) `tabIndex={-1}` on every Space card shows an outline on click (`spaces-client.tsx:155`)

**5. Member management**
- [ ] Member removal · [ ] Role management
- [ ] (suggestion) Leave Space, transfer ownership, last-owner guard, revoke invite

**6. Shopping lists**
- [x] Shared shopping lists · [x] Sync between members (`a7aa83f`)
- [ ] (suggestion) Fix the grocery policy gaps before launch

**7. Expenses**
- [x] Expense splitting · [x] Settlement (0004, `2459386`)
- [ ] 0005: let people delete accounts without losing history; rule for Spaces with no owner (deferred)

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
