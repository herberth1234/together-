# Backend audit: repository vs production (`public` schema)

Author: backend-engineer. READ-ONLY audit, 2026-11-21. Nothing was modified or executed.

Sources:
- Dump: `/mnt/c/Users/samir/Desktop/together-/supabaseremote_public_schema.sql` (cited below as `D:<line>`).
- Migration: `supabase/migrations/0001_foundation.sql` (`M:<line>`).
- Note: `supabase/remote_public_schema.sql` exists but is **0 bytes**. The real dump is the root-level file whose name is missing a slash (`supabaseremote_...`). One of them should be removed or renamed so nobody audits the empty one.

Verification of the coordinator's findings:
- 4 grocery tables: CONFIRMED (D:294, 311, 335, 351).
- 5 extra functions: CONFIRMED (D:135, 187, 215, 236, 250).
- 7 triggers: CONFIRMED (D:517-541).
- **Policies: 13 grocery policies, not 14.** Production has 20 policies in total, and 7 of them come from 0001. Count: categories 4, lists 4, items 4, history 1.
- Default privileges grant ALL / EXECUTE to anon: CONFIRMED (D:758-870, 874-897).
- Otherwise the 0001 objects match: CONFIRMED. Column types, checks, PKs, FKs, the indexes `space_members_user_id_idx` and `space_invitations_code_idx`, all 7 policies and all 6 functions are identical. The only textual difference is that the `invite_code` default is `extensions.gen_random_bytes` (D:384) where 0001 has unqualified `gen_random_bytes` (M:35). That is pg_dump qualifying the Supabase `extensions` schema. It is not drift.

---

## 1. Object inventory

Repo code that touches anything: `src/app/page.tsx:21-24`, `src/app/spaces/page.tsx:15`, `src/components/spaces-client.tsx:25,43`, and `src/components/auth-form.tsx:23` (signUp, which fires `handle_new_user` indirectly). A grep of `src/` for `grocery` returns nothing.

### Tables
| Table | Dump | In 0001 | Repo usage | Status |
|---|---|---|---|---|
| profiles | D:369 | yes M:6 | none directly (filled by trigger on signUp) | REPRESENTED |
| spaces | D:411 | yes M:14 | embedded via `space_members` select (page.tsx:23, spaces/page.tsx:15); insert via `create_space` | REPRESENTED |
| space_members | D:399 | yes M:23 | `.from("space_members")` page.tsx:22, spaces/page.tsx:15 | REPRESENTED |
| space_invitations | D:381 | yes M:32 | indirectly via `create_space_invite` | REPRESENTED |
| grocery_categories | D:294 | no | none | UNREPRESENTED |
| grocery_items | D:311 | no | none | UNREPRESENTED |
| grocery_lists | D:335 | no | none | UNREPRESENTED |
| grocery_purchase_history | D:351 | no | none | UNREPRESENTED |

### Functions
| Function | Dump | In 0001 | Definer | Repo usage | Status |
|---|---|---|---|---|---|
| create_space(text,text) | D:26 | yes M:82 | yes | `.rpc` spaces-client.tsx:25 | REPRESENTED |
| create_space_invite(uuid) | D:47 | yes M:99 | yes | `.rpc` spaces-client.tsx:43 | REPRESENTED |
| join_space_with_code(text) | D:111 | yes M:113 | yes | none (next milestone) | REPRESENTED |
| handle_new_user() | D:65 | yes M:46 | yes | trigger on auth.users (the trigger itself is not in the dump) | REPRESENTED |
| is_space_member(uuid) | D:97 | yes M:61 | yes | policies only | REPRESENTED |
| is_space_admin(uuid) | D:81 | yes M:70 | yes | policies only | REPRESENTED |
| record_grocery_purchase() | D:135 | no | yes | none | UNREPRESENTED |
| seed_space_grocery_categories() | D:187 | no | yes | fires on every `create_space` | UNREPRESENTED |
| set_grocery_purchase_details() | D:215 | no | no (invoker) | none | UNREPRESENTED |
| set_updated_at() | D:236 | no | no | none | UNREPRESENTED |
| validate_grocery_item_category() | D:250 | no | yes | none | UNREPRESENTED |

### Triggers (all in `public`; none on spaces' children, space_members or profiles)
| Trigger | Dump | Table / timing | Function | In 0001 | Status |
|---|---|---|---|---|---|
| create_default_grocery_categories | D:517 | spaces AFTER INSERT | seed_space_grocery_categories | no | UNREPRESENTED, **affects create_space** |
| grocery_categories_updated_at | D:521 | grocery_categories BEFORE UPDATE | set_updated_at | no | UNREPRESENTED |
| grocery_items_updated_at | D:525 | grocery_items BEFORE UPDATE | set_updated_at | no | UNREPRESENTED |
| grocery_lists_updated_at | D:529 | grocery_lists BEFORE UPDATE | set_updated_at | no | UNREPRESENTED |
| grocery_purchase_history_trigger | D:533 | grocery_items AFTER UPDATE OF is_purchased | record_grocery_purchase | no | UNREPRESENTED |
| set_grocery_purchase_details_trigger | D:537 | grocery_items BEFORE UPDATE OF is_purchased | set_grocery_purchase_details | no | UNREPRESENTED |
| validate_grocery_item_category_trigger | D:541 | grocery_items BEFORE INSERT OR UPDATE OF category_id, list_id | validate_grocery_item_category | no | UNREPRESENTED |
| on_auth_user_created | not in dump (auth schema) | auth.users AFTER INSERT | handle_new_user | yes M:58 | UNVERIFIED (see §7) |

Note: `spaces.updated_at` and `profiles.updated_at` have **no** updated_at trigger in either 0001 or production, so they never change after insert.

### Policies (20)
| Policy | Table / cmd | Dump | In 0001 | Status |
|---|---|---|---|---|
| Users can read their own profile | profiles SELECT | D:719 | M:138 | REPRESENTED |
| Users can update their own profile | profiles UPDATE | D:723 | M:140 | REPRESENTED |
| Members can read their Spaces | spaces SELECT | D:675 | M:143 | REPRESENTED |
| Admins can update their Spaces | spaces UPDATE | D:655 | M:145 | REPRESENTED |
| Owners can delete their Spaces | spaces DELETE | D:713 | M:147 (`id` resolves to `spaces.id`, D:715) | REPRESENTED |
| Members can see Space membership | space_members SELECT | D:679 | M:153 | REPRESENTED |
| Admins can manage invitations | space_invitations SELECT | D:647 | M:156 | REPRESENTED |
| Admins can create grocery categories | grocery_categories INSERT | D:635 | no | UNREPRESENTED |
| Admins can delete grocery categories | grocery_categories DELETE | D:639 | no | UNREPRESENTED |
| Admins can update grocery categories | grocery_categories UPDATE | D:651 | no | UNREPRESENTED |
| Members can view grocery categories | grocery_categories SELECT | D:695 | no | UNREPRESENTED |
| Members can create grocery lists | grocery_lists INSERT | D:665 | no | UNREPRESENTED |
| Members can view grocery lists | grocery_lists SELECT | D:705 | no | UNREPRESENTED |
| Members can update grocery lists | grocery_lists UPDATE | D:691 | no | UNREPRESENTED |
| Admins can delete grocery lists | grocery_lists DELETE | D:643 | no | UNREPRESENTED |
| Members can add grocery items | grocery_items INSERT | D:659 | no | UNREPRESENTED |
| Members can view grocery items | grocery_items SELECT | D:699 | no | UNREPRESENTED |
| Members can update grocery items | grocery_items UPDATE | D:683 | no | UNREPRESENTED |
| Members can delete grocery items | grocery_items DELETE | D:669 | no | UNREPRESENTED |
| Members can view grocery purchase history | grocery_purchase_history SELECT | D:709 | no | UNREPRESENTED |

RLS is enabled on all 8 tables (D:727-748). None of them has FORCE ROW LEVEL SECURITY in the dump.

### Foreign keys (18)
| FK | Dump | On delete | In 0001 |
|---|---|---|---|
| profiles.id -> auth.users | D:606 | CASCADE | yes M:7 |
| spaces.created_by -> auth.users | D:631 | **RESTRICT** | yes M:18 |
| space_members.space_id -> spaces | D:621 | CASCADE | yes M:24 |
| space_members.user_id -> auth.users | D:626 | CASCADE | yes M:25 |
| space_invitations.space_id -> spaces | D:616 | CASCADE | yes M:34 |
| space_invitations.created_by -> auth.users | D:611 | CASCADE | yes M:36 |
| grocery_categories.space_id -> spaces | D:551 | CASCADE | no |
| grocery_categories.created_by -> auth.users | D:546 | **NO ACTION** | no |
| grocery_lists.space_id -> spaces | D:581 | CASCADE | no |
| grocery_lists.created_by -> auth.users (NOT NULL) | D:576 | **NO ACTION** | no |
| grocery_items.list_id -> grocery_lists | D:566 | CASCADE | no |
| grocery_items.category_id -> grocery_categories(id) | D:561 | SET NULL | no |
| grocery_items.added_by -> auth.users | D:556 | **NO ACTION** | no |
| grocery_items.purchased_by -> auth.users | D:571 | **NO ACTION** | no |
| grocery_purchase_history.space_id -> spaces | D:601 | CASCADE | no |
| grocery_purchase_history.list_id -> grocery_lists | D:591 | SET NULL | no |
| grocery_purchase_history.item_id -> grocery_items | D:586 | SET NULL | no |
| grocery_purchase_history.purchased_by -> auth.users | D:596 | SET NULL | no |

Other unrepresented objects: 7 indexes (D:481-505), unique `(space_id,id)` (D:432) and `(space_id,name)` (D:437) on grocery_categories, and the check constraints D:304, 327, 328, 344.

---

## 2. Contract analysis

### Existing repo calls
**C-1 `create_space`** (spaces-client.tsx:25)
- Production: `create_space(space_name text, space_description text DEFAULT NULL) RETURNS TABLE(id uuid, name text, description text, created_at timestamptz)` (D:26). PostgREST returns a 1-element array.
- The caller sends `{space_name, space_description: string|null}`, which matches. It handles an array or an object (L27) and reads only `created.id`. It rebuilds name, description and created_at locally; `created_at` comes from the client clock, not the server. Its trimming matches the server (`trim`, `nullif(trim,'')`).
- Errors (P0001): `You must be signed in.`, `Space name must be 1–60 characters.` Raw 23514 check-constraint text appears only if the description is over 180 characters (the UI caps it at 180, L60).
- The seed trigger does not change the return shape (§3).

**C-2 `create_space_invite`** (spaces-client.tsx:43)
- Production: `(target_space_id uuid) RETURNS TABLE(invite_code text, expires_at timestamptz)` (D:47), returned as an array. The caller handles both shapes (L45) and ignores `expires_at`.
- Error: `Only Space owners and admins can create invites.` A signed-out caller gets the same message, because `is_space_admin` returns false for a null uid. A 23505 on `invite_code` (40-bit random) is possible but negligible.

**C-3 `join_space_with_code`**: not called.
- Production: `(code text) RETURNS uuid` (D:111), a scalar.
- Behavior differs from the approved P3/R3: an existing member still consumes a use (D:125-126 runs `uses + 1` unconditionally). The approved 0002 plan already targets this.

**C-4 `space_members` query, `/spaces`** (spaces/page.tsx:15)
- `select("role, spaces(id,name,description,created_at)").eq("user_id", user.id)` is valid. The embed resolves through `space_members_space_id_fkey` (D:621, many-to-one), so `spaces` comes back as an object or null at runtime.
- `role` is typed `string`, though the DB restricts it to `owner|admin|member` (D:404). There is no `.order()`, so row order is undefined.

**C-5 `space_members` query, home page** (page.tsx:21-24): **DEFECT (app-side, latent).**
- It calls `.order("created_at", { ascending: false })` on `space_members`, which has no `created_at` column (D:399-405 has `space_id, user_id, role, joined_at`). PostgREST will reject this with a 400 (42703). The error is discarded (`const { data: memberships }`), so `spaces` is always `[]`.
- There is also no `.eq("user_id", …)`, so RLS (D:679) would return every co-member's row as well, giving duplicate Spaces.
- The `spaces` variable is never rendered (L33-85), so users see nothing wrong today. Runtime behavior was not executed; the error follows from the schema.

**C-6 signUp** (auth-form.tsx:23): passes no `options.data.display_name`, so `handle_new_user` (D:71) always uses the email local part. Nothing in `src/` reads `profiles`.

### Implied contracts of the grocery objects (for any future client; not a feature design)
- **grocery_lists**
  - Writable fields: `space_id` (required), `name` (required, non-blank, D:344), `description`, `archived_at`.
  - `created_by` defaults to `auth.uid()`, is NOT NULL (D:340), and the INSERT policy requires it to equal `auth.uid()` (D:665). Clients should omit it.
  - `updated_at` is maintained by a trigger (D:529).
  - Any member can update any column (D:691). Only admins can delete (D:643).
- **grocery_items**
  - Required fields: `list_id` and `name` (non-blank). `quantity` is numeric(10,2), must be > 0, and defaults to 1 (D:315, 328).
  - `added_by` defaults to `auth.uid()` and the INSERT policy requires `= auth.uid()` (D:659). Omit it.
  - `category_id`: when it is set, the trigger (D:258-280) checks that the category belongs to the list's Space and **overwrites `category`** with the category name. Errors: `Grocery list not found` or `Category must belong to the same space as the grocery list`. When `category_id` is null, `category` is free text and not validated.
  - Toggling `is_purchased` false->true sets `purchased_by = auth.uid()` and `purchased_at = now()` (D:220-222). true->false clears both. Client-supplied values are overwritten only when `is_purchased` is in the UPDATE's SET list and actually changes.
  - Each false->true transition inserts one `grocery_purchase_history` row (D:142-176). Un-checking does not remove it.
  - Postgres numeric comes back from PostgREST as a JSON number. Clients should treat `quantity` as a number with 2 decimals.
- **grocery_categories**
  - Every Space created through the trigger gets 10 defaults (`is_default=true`, emoji icon, D:195-204). Names are unique per Space (D:437).
  - Only admins can insert (with `created_by = auth.uid()`), update or delete, defaults included (D:635, 639, 651). Members can only read them.
  - **Spaces created before the trigger existed may have no categories** (SUSPECTED; query Q9).
- **grocery_purchase_history**
  - Read-only for members (D:709). It is written only by the definer trigger.
  - It denormalizes `list_name`, `item_name`, `quantity`, `unit` and `category`. `list_id`, `item_id` and `purchased_by` become NULL when their source is deleted.

---

## 3. Behavioral effects on existing flows

### `create_space` now (D:26-41 + D:517 + D:187-209)
1. `create_space` (definer, owner `postgres`, D:44) inserts into `spaces`.
2. The AFTER INSERT trigger fires immediately, **before** the owner row in `space_members` is inserted (D:37). `seed_space_grocery_categories` (definer, owner `postgres`, D:212) inserts 10 rows into `grocery_categories`.
3. Then the owner's membership row is inserted, and the function returns.

Can step 2 fail and roll back Space creation?
- **RLS: no (CONFIRMED by dump).** `grocery_categories` is owned by `postgres` (D:308), the function runs as `postgres`, and there is no FORCE RLS, so the owner bypasses RLS. This matters: if RLS did apply, the INSERT policy (D:635) would **fail**. `is_space_admin(new_space.id)` is false at that moment because the membership row does not exist yet, and the inserted rows do not set `created_by`, so it would be compared against the default. **Fragility:** if anyone ever adds `FORCE ROW LEVEL SECURITY` to grocery_categories, changes its owner, or reorders the trigger to run after the membership insert under RLS, then every `create_space` call fails.
- **Null `created_by`: no (CONFIRMED by function semantics).** `auth.uid()` reads the request's JWT claim settings, not `current_user`, so it still returns the caller's uid inside a definer function. `create_space` has already rejected a null uid (D:32). The column is nullable anyway (D:301), so even inserts from the SQL editor or with a service role (null uid) succeed. The FK (D:546) is satisfied because the same uid already passed `spaces.created_by` (D:631).
- **Unique conflicts: no.** The Space id is new, and `ON CONFLICT (space_id, name) DO NOTHING` (D:205) is backed by D:437. The names pass the check at D:304.
- **Net:** step 2 adds no new failure mode beyond the existing `spaces` insert (CONFIRMED). The only cost is 10 extra rows per Space, and the creator becomes `created_by` of all 10. That matters for user deletion below.

### space_members / profiles
- No trigger exists on `space_members` or `profiles` (all triggers are at D:517-541). `create_space_invite` and `join_space_with_code` touch no grocery objects. **Nothing grocery-related fires on membership or profile flows** (CONFIRMED for `public`; triggers on auth.users are not visible, see Q1).
- A member who leaves (no RPC exists yet) keeps their `added_by` and `created_by` attribution. Their grocery rows are not removed.

### Space deletion (owner, D:713)
- `spaces` cascades to: space_members (D:621), space_invitations (D:616), grocery_categories (D:551), grocery_lists (D:581) -> grocery_items (D:566), and grocery_purchase_history (D:601).
- Side effects inside the cascade: grocery_items.category_id is SET NULL (D:561), and history.list_id / item_id are SET NULL (D:586, 591) on rows that are themselves being deleted.
- The SET NULL on `grocery_items.category_id` is an UPDATE OF category_id, so `validate_grocery_item_category` fires during the cascade. It looks up the item's list. If the categories cascade runs before the lists cascade, the list still exists and the trigger passes with category_id NULL. If the lists cascade runs first, the items are already gone. **Expected to succeed: SUSPECTED-safe, not tested.** The RI action order depends on constraint OIDs, which the dump does not show. Recommended check: a `begin; delete from public.spaces where id = '<test space with items>'; rollback;` smoke test.
- **Standalone category delete** by an admin: items keep the stale `category` text, with category_id NULL.

### User deletion (auth.users row)
FKs that **block** deletion while referencing rows exist:
1. `spaces.created_by` RESTRICT (D:631, from 0001).
2. `grocery_categories.created_by` NO ACTION (D:546). This includes the 10 seeded rows per Space the user created.
3. `grocery_lists.created_by` NO ACTION, NOT NULL (D:576, 340). Changing it to SET NULL would also require dropping NOT NULL.
4. `grocery_items.added_by` NO ACTION (D:556).
5. `grocery_items.purchased_by` NO ACTION (D:571).

Cascades that remove data: profiles (D:606), space_members (D:626), and space_invitations.created_by (D:611; deleting a user deletes the invites they created). `grocery_purchase_history.purchased_by` is SET NULL (D:596).

Practical effect: a user who ever added or purchased an item, or created a list or category, in any Space cannot be deleted until those rows are removed or reassigned. This extends the existing P5 issue.

---

## 4. Permissions and security vs. assumptions

| # | Finding | Status |
|---|---|---|
| P-1 | 0001 grants (M:159-170) assume narrow table and function privileges. Production grants ALL on every table to anon and authenticated (D:826-870) and EXECUTE on every function to anon (D:758-822). The CLAUDE.md model ("RPCs, not table grants") still holds **only because RLS is enabled everywhere** and every policy is `TO authenticated`. RLS is the sole boundary. | CONFIRMED |
| P-2 | `ALTER DEFAULT PRIVILEGES` (D:884-897) means **every future function or table gets anon EXECUTE/ALL automatically**. 0002+ must explicitly `revoke … from public, anon`. `PUBLIC` still holds EXECUTE on all functions except `is_space_*` (only D:776 and D:783 revoke from PUBLIC), so revoking from anon alone is not enough. | CONFIRMED |
| P-3 | anon can call `create_space`, `join_space_with_code` and `create_space_invite` via RPC. Each raises P0001 (`You must be signed in.` / the admin message), so this is not exploitable. **However, join plan Amendment 1 expects a signed-out caller to get `42501`/HTTP 401. That only happens once anon and PUBLIC EXECUTE are revoked.** Until then the client receives a P0001 message. | CONFIRMED |
| P-4 | Trigger functions with anon EXECUTE cannot be invoked directly (`returns trigger`). Harmless. | CONFIRMED |
| P-5 | GRANT ALL includes TRUNCATE, REFERENCES and TRIGGER, and RLS does not apply to TRUNCATE. PostgREST does not expose these, so they are not reachable through the API. This is a defense-in-depth gap only. | SUSPECTED non-issue |
| P-6 | `spaces` UPDATE (D:655) has no column restriction. Admins can rewrite `created_by` to any existing user (blocking that user's deletion via RESTRICT) and `created_at`. Changing `id` fails on FKs. (Known P4.) | CONFIRMED |
| P-7 | `grocery_items` UPDATE (D:683): members can change **any column**. That includes `added_by`, and `purchased_by`/`purchased_at` without touching `is_purchased` (the triggers only fire on `UPDATE OF is_purchased`), so attribution can be forged. | CONFIRMED |
| P-8 | `grocery_items` INSERT with `is_purchased=true` bypasses both purchase triggers (they are UPDATE-only). `purchased_by`/`purchased_at` take whatever the client sent, and **no history row** is written. | CONFIRMED |
| P-9 | `grocery_purchase_history` has SELECT only (D:709). Repeated check/uncheck inflates history, and no role can correct or delete rows except through the Space cascade. Whether this is a defect depends on intent. | CONFIRMED behavior / defect SUSPECTED |
| P-10 | `grocery_lists` UPDATE (D:691): any member can change `created_by` (to any existing user) and `space_id` (to another Space they belong to). Moving a list does not re-validate its items' `category_id` (the trigger fires on items only), which leaves items pointing at categories from the old Space. Old history rows keep the old `space_id`. | CONFIRMED |
| P-11 | `grocery_categories` UPDATE (D:651): an admin of two Spaces can move a category's `space_id`, and items in the original Space keep referencing it. The composite unique `(space_id,id)` (D:432) suggests a composite FK was intended, but `grocery_items.category_id` references `id` only (D:561). Admins can also rewrite `created_by` and delete `is_default` rows. | CONFIRMED |
| P-12 | Categories INSERT check `created_by = auth.uid()` (D:635) is correct for client inserts. The seed path does not go through it (owner bypass, §3). Members, as opposed to admins, cannot add categories. That is a product choice and is not documented anywhere. | CONFIRMED |
| P-13 | `validate_grocery_item_category` is SECURITY DEFINER and runs before the RLS WITH CHECK. A non-member inserting an item against a foreign `list_id` gets `Grocery list not found` or `Category must belong…` instead of an RLS error, which reveals whether a list UUID exists. The UUIDs are random, so impact is low. | SUSPECTED (low) |
| P-14 | CLAUDE.md says shopping lists are "planned but not built yet". The database has a full grocery schema, and `create_space` now writes grocery rows. CLAUDE.md does not mention either. | CONFIRMED |

---

## 5. Types

- **No generated types exist.** There is no `database.types.ts` or similar under `src/`. `createServerClient(url, key, …)` (server.ts:9), `createBrowserClient(url, key)` (client.ts:7) and the middleware (middleware.ts:14) have no `<Database>` generic. The `Space | Space[] | null` workaround (page.tsx:8, spaces/page.tsx:8) exists because of this.
- The generated file would need:
  - **Tables (Row/Insert/Update + Relationships):** profiles, spaces, space_members, space_invitations, grocery_lists, grocery_items, grocery_categories, grocery_purchase_history. The relationships are required so that `spaces(...)` embeds are typed as an object.
  - **Functions:**
    - `create_space` — Args `{ space_name: string; space_description?: string | null }`; Returns `{ id: string; name: string; description: string | null; created_at: string }[]`
    - `create_space_invite` — Args `{ target_space_id: string }`; Returns `{ invite_code: string; expires_at: string }[]`
    - `join_space_with_code` — Args `{ code: string }`; Returns `string`. **This changes if 0002 ships.**
    - `is_space_member` / `is_space_admin` — Args `{ target_space_id: string }`; Returns `boolean`
    - Trigger functions are not useful for clients.
  - **Not generated (domain types to hand-write in `src/lib/`):** a `SpaceRole = "owner" | "admin" | "member"` union. The CHECK at D:404 is not an enum, so `gen types` emits `string`.
- **Recommendation (P7, needs PO approval; not run):**
  - After 0002 is applied, run `npx supabase gen types typescript --linked --schema public > src/lib/supabase/database.types.ts`. The project is linked via `supabase/.temp/linked-project.json`. This needs `supabase login`, and the CLI is not in `package.json`, so `npx` would fetch it; that is a package choice for the PO.
  - Then add `<Database>` to all three client factories.
  - Generate after 0002 so that the join return type is correct.
  - Alternative: the MCP `generate_typescript_types` tool, if the `development` feature is enabled.

---

## 6. Classification

**(a) Missing documentation / types / migration representation**
- A1. All grocery objects are unrepresented in `supabase/migrations/`: 4 tables, 5 functions, 7 triggers, 13 policies, 12 FKs, 7 indexes, 2 uniques and 4 checks. The repo cannot rebuild production. A representation-only migration (`create … if not exists` that mirrors the dump) needs a PO decision; none is written here.
- A2. CLAUDE.md and README do not describe the grocery schema, the seed trigger in `create_space`, or the fact that RLS is the only boundary (P-1, P-14).
- A3. 0001 grants are effectively no-ops, and default privileges grant anon access to all future objects (P-1, P-2).
- A4. There are no `Database` types (§5).
- A5. The empty `supabase/remote_public_schema.sql` sits beside the misnamed root dump.
- A6. Migration history and the `auth.users` trigger are unverified (§7).
- A7. `spaces.updated_at` and `profiles.updated_at` are never maintained (no trigger). Low severity.

**(b) Missing application functionality (PO-approved requirements only)**
- B1. Join UI (R1-R7): no caller of `join_space_with_code` exists.
- B2. `join_space_with_code` consumes a use for existing members, which violates approved P3/R3 (D:125-126). Planned in 0002, which is blocked on this comparison.
- Grocery UI is **not** (b): the PO said "Do not begin grocery management yet."

**(c) Actual defects**
- C1. page.tsx:24 orders by a nonexistent `space_members.created_at` and has no user filter. The query errors silently. It is latent because the result is never rendered. Frontend-owned.
- C2. User deletion is blocked by 4 NO ACTION grocery FKs plus `spaces` RESTRICT (§3). This extends P5.
- C3. Grocery attribution can be forged: P-7 and P-8 (CONFIRMED).
- C4. Cross-Space category references are possible through `space_id` updates on lists or categories: P-10 and P-11 (CONFIRMED, low severity).
- C5. Unscoped column UPDATE on `spaces.created_by`: P-6 (CONFIRMED, known P4).
- C6. Purchase history can be inflated and has no correction path: P-9 (SUSPECTED defect; depends on intent).
- C7. Existence oracle in the category trigger: P-13 (SUSPECTED, low).
- C8. Fragility, not yet a defect: `create_space` depends on the owner bypassing RLS on grocery_categories (§3).
- Not a defect: anon EXECUTE on the RPCs (P-3), but it changes the expected signed-out error code in the join plan.

---

## 7. Not visible in the dump: read-only queries for the PO

Run these in the SQL Editor. All are SELECT-only.

```sql
-- Q1. Triggers on auth.users (expect on_auth_user_created -> handle_new_user)
select tgname, tgenabled, pg_get_triggerdef(oid)
from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;

-- Q2. Extensions and their schemas
select e.extname, e.extversion, n.nspname
from pg_extension e join pg_namespace n on n.oid = e.extnamespace order by 1;

-- Q3. Migration history (table may not exist if the CLI never pushed)
select to_regclass('supabase_migrations.schema_migrations') as tbl;
select version, name from supabase_migrations.schema_migrations order by version; -- only if tbl is not null

-- Q4. RLS / FORCE RLS and owners of public tables
select c.relname, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) as owner
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;

-- Q5. Role attributes relevant to definer functions
select rolname, rolsuper, rolbypassrls from pg_roles
where rolname in ('postgres','anon','authenticated','service_role');

-- Q6. Effective EXECUTE per function (includes PUBLIC inheritance)
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec, p.proacl
from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1;

-- Q7. Storage buckets and storage policies
select id, name, public from storage.buckets;
select policyname, tablename, cmd, roles from pg_policies where schemaname = 'storage';

-- Q8. Realtime publication membership
select * from pg_publication_tables where pubname = 'supabase_realtime';

-- Q9. Spaces missing the seeded default categories (created before the trigger)
select s.id, s.created_at, count(c.id) filter (where c.is_default) as defaults
from public.spaces s left join public.grocery_categories c on c.space_id = s.id
group by s.id, s.created_at having count(c.id) filter (where c.is_default) < 10;

-- Q10. Existing grocery data volume
select (select count(*) from public.grocery_lists) lists, (select count(*) from public.grocery_items) items,
       (select count(*) from public.grocery_categories) cats, (select count(*) from public.grocery_purchase_history) history;

-- Q11. Scheduled jobs / event triggers / webhooks that could touch public
select to_regclass('cron.job') as cron_tbl;            -- if not null: select jobname, schedule, command from cron.job;
select evtname, evtevent, evtfoid::regproc from pg_event_trigger;
select to_regclass('supabase_functions.hooks') as hooks_tbl;

-- Q12. Auth configuration: not exposed via SQL. Check in Dashboard > Authentication
-- (email confirmation on/off, password policy, Site URL / redirect URLs). Proxy:
select count(*) filter (where email_confirmed_at is null) as unconfirmed, count(*) as total from auth.users;
```
