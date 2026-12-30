# Lofi's Summit

A Habitica-inspired alpine pixel-art RPG habit tracker starring **Lofi** and companions (**Pip**, **Kael**, and **Mina**), with **Firebase Authentication (Email/Password)** and **Cloud Firestore** save sync (project `lofi-2dc48`).

## Features
- **Habits, Dailies, To-Dos & Rewards** with streaks, checklists, tags, difficulty tiers, HP/XP/MP/Gold/Gems, and Habitica-style daily Cron.
- **Animated Pixel Stage**: 6-frame state-matched animations (idle, water bend, dance, air-write `"sui"`, wave, attack, shield, hurt, overhead item pickup) plus companion random idle actions.
- **RPG Progression**: Classes, quests & bosses, pets & mounts, gear shop, armoire, alpine regions, rotating bounties, and daily check-in.
- **Cloud Sync (Firebase)**: Email/Password account creation, sign-in, password reset, debounced auto-sync, and safe conflict resolution stored privately per user at `/saves/{uid}`.

## Deploy on Vercel
1. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import this repository.
2. `vercel.json` is preconfigured to serve `dist/` directly (`dist/index.html` is already built and self-contained).
3. Click **Deploy**.
4. After deployment, open **Firebase Console → Authentication → Settings → Authorized domains** for `lofi-2dc48` and add your Vercel hostname (e.g. `lofi-summit.vercel.app`, without `https://`) so password reset and verification links work.

## Deploy on Firebase Hosting (Optional)
```bash
npx -y firebase-tools@latest login
npx -y firebase-tools@latest deploy --only hosting
```

## Local Development
```bash
# Run unit tests
node --test tests/rules.test.mjs

# Rebuild single-file dist/index.html after editing src/ or assets/
node build.mjs
```

See [CREDITS.md](CREDITS.md) for sprite, item, and creature asset credits.
