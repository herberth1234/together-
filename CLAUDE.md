# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Together is a shared-household app (roommates, families, friends) built with Next.js 15 (App Router), React 19, Tailwind CSS v4, and Supabase (auth + Postgres). It is at the MVP-foundation stage: email/password auth, profiles, Spaces, owner membership, and creating invite codes. Joining with a code, member management, shopping lists, expenses and AI recipes are planned but not built yet. See README.md for the current scope and roadmap.

## Commands

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
npm run lint     # ESLint 9 flat config (next/core-web-vitals + next/typescript)
npx tsc --noEmit # type-check (no script defined)
```

There is no test framework or test suite yet.

## Environment

`.env.local` needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (template: `.env.example`). Only the anon/publishable key is used anywhere. Never introduce a `service_role` key into this app.

When these vars are missing, the app degrades instead of crashing: the middleware skips session refresh, the home page renders without a user, and `/spaces` redirects to `/`. Keep that behavior when touching these paths.

## Architecture

**Supabase clients**: there are two factories, both named `createClient`:
- `src/lib/supabase/server.ts`: async, cookie-based, for Server Components and server code. Its `setAll` swallows errors because Server Components cannot write cookies.
- `src/lib/supabase/client.ts`: browser client for `"use client"` components.
- `src/middleware.ts` calls `supabase.auth.getUser()` on every non-static request to refresh the session cookie. This is the only place session cookies get rewritten.

**Page pattern**: server pages (`src/app/*/page.tsx`) do the auth check and initial data fetch with the server client, then pass the results as props to a client component in `src/components/` (`spaces-client.tsx`, `auth-form.tsx`). That component does its mutations with the browser client and then calls `router.refresh()`.

**Security model**: the database is the access boundary, not the frontend.
- Every table has RLS enabled. Read access goes through the `public.is_space_member()` / `public.is_space_admin()` security-definer helpers.
- `space_members` and `space_invitations` have no insert/update policies on purpose. Membership and invite writes go only through the RPCs `create_space`, `create_space_invite` and `join_space_with_code`, called via `supabase.rpc(...)`. Add new privileged operations as RPCs in the same style, not as table grants.
- Security-definer functions must use `set search_path = ''` and fully qualified names (`public.x`, `auth.uid()`).
- Roles are `owner | admin | member`. Owners and admins can create invites. Only owners can delete a Space.
- A trigger on `auth.users` creates the `profiles` row on signup.
- `join_space_with_code` already exists in SQL but nothing in the UI calls it yet. It is the next milestone.

**Database migrations**: these live in `supabase/migrations/` and are applied by hand: paste them into the Supabase Dashboard SQL Editor. The project has no Supabase CLI or local DB setup. Tables and functions use `if not exists` / `create or replace`, but the `create policy` statements are not idempotent, so re-running `0001_foundation.sql` fails. Put schema changes in a new numbered migration file instead of editing 0001.

## Styling

Tailwind v4 is loaded via `@import "tailwindcss"` in `src/app/globals.css`; there is no tailwind config file. Colors are mostly hard-coded hex values in arbitrary classes, e.g. `bg-[#39875a]` (primary green), `text-[#748176]` (muted) and `border-[#e8ede7]` (lines). A few CSS variables in `globals.css` mirror these. Icons come from `lucide-react`. The UI is light-themed, uses rounded cards and pill buttons, and is mobile-first. Path alias: `@/*` → `src/*`.

## Coordination (shared project source of truth)

`docs/coordination/` is the shared, tool-agnostic source of truth for project state. It is committed and shared with collaborators. Every agent and session, whether coordinator or specialist, follows these rules:

- **Before substantial work, read `docs/coordination/STATE.md`** (active feature, blockers, open decisions, backlog) **and `docs/coordination/DECISIONS.md`** (approved product, technical and process decisions; coordinator conventions).
- Read `docs/coordination/PROGRESS.md` when historical context is needed.
- Open files under `docs/coordination/archive/` only when a task needs their evidence (plans, audits, reviews, the SQL test harness). `archive/README.md` indexes them. Archived reports are historical and kept verbatim: paths inside them reflect where files were when they were written.
- **Ownership:** the coordinator (the primary session working with the product owner) is the only writer of `STATE.md`, `DECISIONS.md` and `PROGRESS.md`, and records PO approvals there quoting the PO's words. Specialists report findings to the coordinator and don't edit these three files (the agent definitions in `.claude/agents/` state the same rule).
- When delegating, the coordinator states where the agent may write: by default "write nothing; return findings in your final message", or a report path it names under `docs/coordination/archive/`. This drive is case-insensitive, so `progress.md` / `decisions.md` resolve to the shared files; forbid writes to them explicitly. Check `git status` after each agent run.
- The agents themselves are defined in `.claude/agents/`.
- Never apply SQL to production. `supabase db push` and `supabase migration repair` are prohibited until migration history is reconciled.
