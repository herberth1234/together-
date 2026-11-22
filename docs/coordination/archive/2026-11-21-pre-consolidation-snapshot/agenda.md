# Together — Product Agenda

Maintained by the coordinator. Requirements come from README.md / CLAUDE.md scope unless marked otherwise.
`[x]` = implemented and verified by code inspection. Nothing has been verified in a running app or against the live DB yet.
**(suggestion)** = proposed by an agent/coordinator, not approved by the product owner.

## 0. Engineering foundation
- [x] `npx tsc --noEmit` passes (Feature #0, 2026-11-21)
- [x] `npm run lint` runs and passes (Feature #0, 2026-11-21)
- [x] Middleware applies @supabase/ssr no-cache headers on session refresh (P10, 2026-11-21)
- [ ] (suggestion) Middleware keeps cookies from earlier setAll calls across response rebuilds (reviewer LOW, pre-existing, unreachable today)
- [ ] Live DB confirmed to match `0001_foundation.sql` (blocked: Supabase MCP not authenticated)
- [ ] (suggestion) Generated `database.types.ts` + typed clients
- [ ] (suggestion) `.gitattributes` to stop CRLF churn
- [ ] Repo represents the production grocery schema (P12 baseline, no-op if applied)
- [ ] Investigate the origin of the grocery schema (P11)
- [ ] Update CLAUDE.md (grants are no-ops, CLI is linked, grocery layer); `.gitignore` `supabase/.temp/`; relocate the dump file
- [ ] RLS / role-boundary tests (README "before production")

## 1. Auth & session
- [x] Email/password signup and login
- [x] Session refresh in middleware
- [x] Degraded mode when Supabase env vars missing
- [ ] (suggestion) `/auth/callback` route for auto sign-in after email confirmation

## 2. Profiles
- [x] Profile row created on signup (trigger)
- [ ] (suggestion) Co-members can see each other's display names (needed for member list)

## 3. Spaces
- [x] Authenticated Spaces page
- [x] Create a Space (name, description)
- [x] Creator becomes owner
- [x] RLS restricts Space data to members (in migration file; live DB unverified)
- [ ] Space deletion UI (owner only)
- [ ] Fix home page Spaces query (`src/app/page.tsx:18-22`: wrong order column, no user filter, result unused)

## 4. Invitations & joining  ← next milestone
- [x] Owners/admins create an invite code and copy it
- [ ] Join a Space with an invite code (RPC exists, no UI)
- [ ] Re-join by an existing member (including with an expired code): no invite use consumed, role kept, recognized, stays on /spaces with the Space highlighted (APPROVED 2026-11-21)
- [ ] (suggestion) Hide "Invite people" for plain members (UX only)

## 5. Member management
- [ ] Member removal
- [ ] Role management
- [ ] (suggestion) Leave Space, transfer ownership, last-owner guard, revoke invite

## 6. Shopping lists (production schema exists, kept provisionally; no development until the PO approves)
- [ ] (suggestion) Fix latent grocery policy gaps before any grocery UI
- [ ] Shared shopping lists
- [ ] Realtime sync between members

## 7. Expenses
- [ ] Expense splitting
- [ ] Settlement

## 8. AI recipes
- [ ] AI photo/recipe workflow

## Later (README "not implemented yet")
- [ ] Push notifications
- [ ] Recurring bills
- [ ] Native mobile builds
