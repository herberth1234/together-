# Frontend audit: what the UI builds against (read-only, 2026-11-21)

Scope: `src/**`, `next.config.ts` (empty config), `package.json`, compared with `supabaseremote_public_schema.sql` (production `public` dump).
Classes: **(a)** missing types/docs, **(b)** missing app functionality (only where README/PO requires it), **(c)** defect.

## 0. Inventory
- Routes: `/` (src/app/page.tsx), `/login`, `/signup` (thin wrappers around `src/components/auth-form.tsx`), `/spaces` (src/app/spaces/page.tsx + `src/components/spaces-client.tsx`).
- **None of these exist:** server actions (`"use server"`), API route handlers (`route.ts`), custom hooks, `/auth/callback` or `/auth/confirm`, per-Space route, join UI, generated `Database` types.
- Supabase factories: `src/lib/supabase/server.ts:4`, `src/lib/supabase/client.ts:3` (both throw when env vars are missing). The middleware uses its own `createServerClient` (`src/middleware.ts:14`).
- The client is untyped everywhere (no `createClient<Database>`).

## 1–2. Dependency trace and match against production

| # | Location | Call | Production object | Match? |
|---|---|---|---|---|
| D1 | src/middleware.ts:8,26 | skip when env is missing; otherwise `auth.getUser()` (refreshes session only, **no route protection**) | Supabase Auth | OK |
| D2 | src/app/page.tsx:18 | `auth.getUser()` | Auth | OK |
| D3 | src/app/page.tsx:21-24 | `.from("space_members").select("spaces(id,name,description,created_at)").order("created_at",{ascending:false})`, **no `user_id` filter**, error not read | `space_members` (space_id, user_id, role, **joined_at**); embed via `space_members_space_id_fkey` | **Mismatch (c).** `space_members` has no `created_at` (it has `joined_at`), so PostgREST returns 42703, `data` is null, the error is silently dropped and `spaces` is always `[]`. Even if fixed: RLS policy "Members can see Space membership" (`is_space_member(space_id)`) returns *every member row* of every shared Space, so each Space would appear N times (once per member). Also, `spaces` (and `configured`) are **never rendered**, so this is a wasted round-trip that has no visible effect today. The comment at :30 refers to a "setup screen below" that does not exist. |
| D4 | src/app/spaces/page.tsx:12 | `createClient()` throws, then `redirect("/")` (degraded mode) | n/a | OK |
| D5 | src/app/spaces/page.tsx:13-14 | `auth.getUser()`; no user leads to `redirect("/login")`; error ignored | Auth | OK |
| D6 | src/app/spaces/page.tsx:15 | `.from("space_members").select("role, spaces(id,name,description,created_at)").eq("user_id", user.id)`; no `.order()`; error ignored | `space_members.role` text NOT NULL, CHECK owner/admin/member; `spaces.created_at` NOT NULL; `description` nullable | Columns OK. RLS visible: own rows pass `is_space_member`, and the embedded `spaces` row passes "Members can read their Spaces". Gaps: no ordering, so the list order is arbitrary (c, minor). A query error renders the "first Space" empty state instead of an error (c, minor). |
| D7 | src/components/spaces-client.tsx:25-28 | `rpc("create_space",{space_name, space_description})`, result `Array.isArray(data)?data[0]:data`, then `created.id`; the local row is built from the form values and `role:"owner"` | `create_space(space_name text, space_description text default null) RETURNS TABLE(id,name,description,created_at)`, which is an array | Args and shape OK. The new card uses the client-side `name`, `description` and `new Date()` instead of the returned row (cosmetic). An empty array would throw `TypeError` on `created.id` (c, minor). **Hidden coupling:** prod trigger `create_default_grocery_categories` (AFTER INSERT on spaces, `seed_space_grocery_categories`, not in any migration) runs inside `create_space`. If that trigger fails, Space creation fails with a grocery-related error the UI can't explain. `router.refresh()` does not re-sync `useState(initialSpaces)` (OK because of the optimistic insert). |
| D8 | src/components/spaces-client.tsx:43-45 | `rpc("create_space_invite",{target_space_id})`, result `data[0]?.invite_code` | `RETURNS TABLE(invite_code text, expires_at timestamptz)` | Shape OK. `expires_at` is ignored: the 7-day expiry and 20 max uses are never shown (a, UX). No busy state, so repeated clicks mint multiple invites (c, minor). A clipboard failure (insecure context or denied permission) after the RPC succeeds leaves an orphan invite and shows only an error, never the code (c, minor). |
| D9 | src/components/spaces-client.tsx:34-37 | `auth.signOut()` then `push("/")` + `refresh()` | Auth | No error handling or busy state (c, minor). |
| D10 | src/components/auth-form.tsx:23-26 | `auth.signUp({email,password})`, **no `emailRedirectTo`**, no `display_name` metadata. If `data.session` exists, `push("/spaces")` (no `refresh()`); otherwise "Check your email" | Auth + trigger `handle_new_user` (inserts `profiles` with `display_name` = metadata or email local part) | Works. The profile always gets the email-prefix name. `profiles` is **never read** by the UI (email is shown instead) (a). |
| D11 | src/components/auth-form.tsx:28-31 | `auth.signInWithPassword` then `push("/spaces")` + `refresh()` | Auth | OK |

Not used anywhere: `profiles`, `space_invitations` (direct), `join_space_with_code`, `is_space_member`/`is_space_admin`, and all 4 grocery tables.

## 3. Hard-coded or mock UI (src/app/page.tsx). None of it is wired to data.
- :62 "Apartment 4B", :63 "4 members": imply a member count (`space_members`), but the user's real Spaces are fetched and discarded (D3).
- :66 "Your balance $42.50 / You're owed": **no production table** (expenses don't exist).
- :67 "Shopping list 7 items / 3 already bought": implies `grocery_lists` + `grocery_items.is_purchased`.
- :70-71 "This week's list" with "Milk · 1 gallon", etc.: implies `grocery_items.name/quantity/unit/is_purchased` (and possibly `grocery_categories`). Internally inconsistent: header says "3 of 5 done" but only 2 rows are checked (`i < 2`), and the card above says 7 items/3 bought (c, cosmetic).
- :73 "What's in the fridge?" and :79 feature row (lists, split costs, meals): no production backing for recipes or expenses.
- This is a marketing hero shown identically to signed-in users. It visually implies grocery features that production partially has (lists, items, categories, purchase history) but the app does not use. README lists shopping lists as "not implemented", so there is no (b) gap yet. Risk: a signed-in user may think this is their data (a/docs).
- Accurate copy: "Only members of a Space can see its shared information." (spaces-client.tsx:65) and "private to its members" (auth-form.tsx:53) match RLS.

## 4. Local row types (all hand-written, duplicated)
- `Space` src/app/page.tsx:5 `{id,name,description:string|null,created_at}`: matches `spaces`.
- `MembershipRow` src/app/page.tsx:8 `{spaces: Space|Space[]|null}`: matches the embed (many-to-one returns an object; the union is a workaround for the untyped client).
- `SpaceRow` src/app/spaces/page.tsx:5: **duplicate** of `Space` above, matches.
- `MembershipRow` src/app/spaces/page.tsx:8 `{role:string; spaces:...}`: **duplicate name, different shape**. `role: string` is looser than the CHECK `'owner'|'admin'|'member'` (a).
- `Space` src/components/spaces-client.tsx:9 (adds `role:string`): third copy. Same `role` looseness (a).
- RPC results (`create_space`, `create_space_invite`) are untyped (`any` from the untyped client); `created.id` / `invite_code` are unchecked (a).
- Props: `AuthForm {mode:"login"|"signup"}`; `SpacesClient {email:string; initialSpaces:Space[]}`: fine.
- Recommendation (a): one shared, generated or hand-maintained `Database` type in `src/lib` (backend-owned) and a `Role` union.

## 5. Permission assumptions in the UI
- "Invite people" (spaces-client.tsx:63) renders for every role, including `member`. The server rejects it correctly (`create_space_invite` raises "Only Space owners and admins can create invites."), so this is UX only, not a security hole (c, minor). The role is available client-side (`space.role`) but not used for gating.
- No client-side check is acting as authorization. The `/spaces` redirect is navigation only; data access is enforced by RLS. `role:"owner"` in the optimistic insert (:28) is display-only.
- Note (backend, not UI): the dump grants ALL on tables/functions to `anon`, but every policy is `TO authenticated` and the RPCs check `auth.uid()`/`is_space_admin`, so anon gets nothing. Hardening is out of scope here (P4).

## 6. Auth flow
- Signup: `/signup` calls `signUp`. If a session is returned (confirmation disabled), it goes to `/spaces`; otherwise it shows the "check your email, then sign in" message.
- Email confirmation: **no callback route** and no `emailRedirectTo`. The link goes to Supabase `/verify`, which confirms the user and then redirects to the **Site URL** (`/`, plus `?code=` under the @supabase/ssr PKCE default). Nothing exchanges the code, so the user lands on the home page signed out and must sign in manually. This works as the copy describes, but it depends on settings not visible in the dump: email confirmation on/off, Site URL, Redirect URLs, the email template (a custom `token_hash` template pointing to `/auth/confirm` would 404), and the minimum password length (the client enforces 8; the server default is 6) (a).
- Login: `/login`, then `/spaces`. Logout: button on `/spaces`, then `/`.
- Signed-in users visiting `/login` or `/signup` are not redirected (minor). Only `/spaces` is protected (server-side check); the middleware protects nothing.
- Degraded mode (no env): the middleware passes through; `/` renders as signed out (`configured` false, and the catch swallows errors); `/spaces` redirects to `/`; on `/login`/`/signup`, submitting shows the thrown "Supabase is not configured…" message. This matches CLAUDE.md.

## 7. Classified findings
- **(c) defects:** D3 orders by a non-existent column, ignores the error, has no user_id filter (duplicates under RLS), and its result is unused; mock list counts are inconsistent; "Invite people" is shown to members; no busy state or double-mint on invite; clipboard failure orphans the invite; Space creation is coupled to the undocumented grocery-seed trigger; query errors render as the empty state; missing ordering on `/spaces`; signOut has no error handling.
- **(a) types/docs:** three duplicate Space types and two conflicting `MembershipRow`s; `role: string` instead of a union; untyped RPC results and no `Database` type; Auth dashboard settings undocumented beyond the README; mock hero not labelled as illustrative; `profiles` unused; invite expiry and max uses not surfaced; the stale "setup screen" comment.
- **(b) missing functionality (README/PO-backed):** join-with-code UI (README "next build step"; active-feature R1–R7), plus member management, role management and Space deletion UI (README "not implemented"). Grocery UI is **not** a gap under current requirements, even though production has the tables.
