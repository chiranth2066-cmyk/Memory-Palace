# Memory Palace

Train like Patrick Jane. A gamified memory-training game that teaches you to memorise a full 52-card deck in exact sequence — starting with just 5 cards.

## How it plays

- **Levels:** 5 → 10 → 15 → 26 → 52 cards, unlocking at 80%+ accuracy, with 0–3 stars per level
- **Game loop:** XP, ranks (Observer → Mentalist), daily streak, daily quest, missions with claimable rewards, 13 unlockable badges, combos during recall
- **Techniques:** memory palace (method of loci), visualisation, storytelling, chunking, association, mnemonics — taught by playing, with optional "why it works" notes
- **PAO builder:** create a Person–Action–Object image for every card
- **Progress:** accuracy, memorise time, most-missed cards, badges and streak on your player profile

## Accounts & progress storage

Login and progress sync use [Supabase](https://supabase.com) (email auth + Postgres with Row Level Security, so each player only sees their own rows). Progress is also kept locally as a fallback.

To use your own Supabase project:

1. Create a project at supabase.com
2. In the app, open **Connection & sync settings** (footer), copy the setup SQL, and run it in the Supabase SQL Editor
3. Paste your project URL and anon/publishable key in the same settings panel

Never commit a Supabase `service_role` / secret key. The publishable key is safe for client use with RLS enabled.

## Stack

React + TypeScript client, TypeScript server actions, Drizzle/SQLite for local app data, Supabase for auth and synced progress.

## License

[MIT](LICENSE) © 2026 Chiranth
