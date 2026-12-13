# Memory Palace

Train like Patrick Jane. A gamified memory-training game that teaches you to memorise a full 52-card deck in exact sequence — starting with just 5 cards.

## How it plays

- **Levels:** 5 → 10 → 15 → 26 → 52 cards, unlocking at 80%+ accuracy, with 0–3 stars per level
- **Game loop:** XP, ranks (Observer → Mentalist), daily streak, daily quest, missions with claimable rewards, 13 unlockable badges, combos during recall
- **Techniques:** memory palace (method of loci), visualisation, storytelling, chunking, association, mnemonics — taught by playing, with optional "why it works" notes
- **PAO builder:** create a Person–Action–Object image for every card
- **Progress:** accuracy, memorise time, most-missed cards, badges and streak on your player profile

## Deploy on Vercel

This is a Vite + React + TypeScript app. Vercel auto-detects it
(`vercel.json` pins the framework, build command and `dist` output).

1. Import this repo in [Vercel](https://vercel.com/new) — no build
   settings to change.
2. Add the two environment variables below (Project → Settings →
   Environment Variables), then deploy. Without them the game still
   works, saving progress on-device only.
3. In Supabase, add your Vercel domain under Authentication → URL
   Configuration (Site URL + redirect URLs) so email confirmation,
   password-recovery and Google sign-in return to the deployed app.
4. For **Continue with Google**: in Google Cloud, create an OAuth web
   client with authorised redirect URI
   `https://<your-project-ref>.supabase.co/auth/v1/callback`, then in
   Supabase → Authentication → Providers → Google, enable Google and
   paste that client's ID and secret. Until this is done the Google
   button is present but the provider will refuse sign-in.

| Env var | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Your project's anon / publishable key (`sb_publishable_…`) |

Never use the Supabase `service_role` / secret key in these variables —
they are embedded in the client bundle. The publishable key is safe
for client use with Row Level Security enabled.

Local development:

```bash
npm install
cp .env.example .env   # fill in your Supabase values
npm run dev
npm run build          # production build into dist/
```

## Accounts & progress storage

Login and progress sync use [Supabase](https://supabase.com) (email
auth + Postgres with Row Level Security, so each player only sees
their own rows). Progress is also kept in `localStorage` on the device
as a fallback, so the game is fully playable signed-out.

To use your own Supabase project:

1. Create a project at supabase.com
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL
   Editor (creates `profiles`, `progress`, `attempts`, `card_images`
   and `palace_loci` with RLS policies and grants). Tables already
   created by an older version? Run just
   [`supabase/grants.sql`](supabase/grants.sql).
3. Set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in Vercel (see
   above), or paste the project URL and publishable key into the
   app's **Connection & sync settings** (footer) on a device.

## Stack

Vite + React + TypeScript + Tailwind CSS 4, TanStack Query,
localStorage for on-device progress, Supabase for auth and synced
progress. No server required — it deploys as a static site.

## License

[MIT](LICENSE) © 2026 Chiranth
