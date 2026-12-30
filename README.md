# Lofi's Summit

A Habitica-inspired alpine pixel-art RPG habit tracker starring **Lofi** and companions (**Pip**, **Kael**, and **Mina**), with **Firebase Authentication (Email/Password)** and **Cloud Firestore** save sync (project `lofi-2dc48`).

## Features
- **Habits, Dailies, To-Dos & Rewards** with streaks, checklists, tags, difficulty tiers, HP/XP/MP/Gold/Gems, and Habitica-style daily Cron.
- **Animated Pixel Stage**: 6-frame state-matched animations (idle, water bend, dance, air-write `"sui"`, wave, attack, shield, hurt, overhead item pickup) plus companion random idle actions.
- **RPG Progression**: Classes, quests & bosses, pets & mounts, gear shop, armoire, alpine regions, rotating bounties, and daily check-in.
- **Cloud Sync (Firebase)**: Email/Password account creation, sign-in, password reset, debounced auto-sync, and safe conflict resolution stored privately per user at `/saves/{uid}`.
