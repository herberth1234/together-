# Together

A clean, light, mobile-friendly shared household app. People join a shared Space, keep one grocery list, and split expenses.

## Requirements

- Node.js 20.9 or newer
- npm
- A Supabase account and project
- Visual Studio Code (recommended)

## 1. Open the project

1. Extract `together-app.zip`.
2. Open the extracted `together-app` folder in Visual Studio Code.
3. Open Terminal → New Terminal.

## 2. Install dependencies

```bash
npm install
```

## 3. Create and configure Supabase

1. Create a project at https://supabase.com/dashboard.
2. In the project dashboard, open **SQL Editor**.
3. Open the files in `supabase/migrations/` in number order, from `0001` to `0004`.
4. Paste each complete file into the SQL Editor and run it once.
5. Open **Project Settings → API** (or API Keys).
6. Copy the Project URL and the publishable/anon client key.

**Grocery lists need more setup:** their tables exist in the current Supabase project, but no migration creates them yet. Grocery lists won't work in a brand-new project.

Create a file named `.env.local` in the project root (same folder as `package.json`):

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Do not put a Supabase `service_role` key in this file. Never expose it in browser code.

## 4. Configure email authentication

In Supabase Dashboard → Authentication → URL Configuration:
- Set Site URL to `http://localhost:3000`.
- Add `http://localhost:3000/**` to Redirect URLs if required.

For easier local testing, you can temporarily disable email confirmation in Authentication → Providers → Email. For a real launch, keep email confirmation enabled and configure SMTP.

## 5. Run the app

```bash
npm run dev
```

Open http://localhost:3000.

Create an account, sign in, and create your first Space. The database function creates the Space and its owner membership atomically.

## Current MVP scope

Working once Supabase is configured:
- Signup and login with email/password
- Supabase session handling
- Profile creation on signup
- Authenticated Spaces page
- Create a Space (name and description)
- Owner membership
- Create an invite code, or reuse the Space's active one, and copy it to the clipboard
- Join a Space with an invite code
- One shared grocery list per Space: add, edit, check off and delete items, with a bought history
- Grocery changes shared through Supabase Realtime, with a check every 3 seconds as backup
- Expenses in US dollars: choose who paid and split equally between chosen members
- Balances, who owes whom, and partial or full payments recorded by hand
- Expense and payment history, with a way to cancel your own mistakes
- A name that each person chooses for each Space's expenses
- RLS policies restricting Space data to members

Expenses only track balances. The app does not move money.

Not implemented yet:
- Invite links
- Member removal, role management, Space deletion UI
- Multiple or recurring grocery lists, and turning a grocery item into an expense
- Uneven splits, receipts and other currencies
- AI photo/recipe workflow and pantry
- Push notifications, recurring bills, budgets, native mobile apps

## Security notes

- The frontend uses only the Supabase publishable/anon key. RLS is the actual access boundary.
- Never disable RLS on user-owned tables.
- Security-definer functions use an empty `search_path` and fully qualified table names.
- Space creation and owner membership happen in one database transaction.
- Invitation codes are random, expire after seven days, have a use limit, and can only be created by Space admins.
- Do not treat an invite code as a secret after it has been shared. Add rate limiting and abuse monitoring before public launch.
- Expense records are canceled, never edited or deleted, and a Space that has them can't be deleted.
- `supabase/tests/0004` tests the expense database rules. Before production, add automated tests for the rest, and configure backups and email delivery.

## Troubleshooting

- **Supabase is not configured:** check `.env.local` spelling and restart `npm run dev`.
- **Invalid login credentials:** confirm the account exists and email confirmation requirements are satisfied.
- **Create Space permission error:** confirm the SQL migrations ran successfully and the signed-in user is authenticated.
- **Invite code copy fails:** clipboard access requires localhost or HTTPS and browser permission.

## Next milestone

A simplified photo-to-recipe AI workflow for the presentation.
