# Lofi's Summit: plan and handoff

Goal: original habit-tracking RPG starring Lofi, delivered as one offline file, dist/index.html (<15 MiB).
Status (2026-12-29): phase 1 done, phase 2 part done (stopped early, low credits). Rules/tests are handled by another worker.

## Environment (checked)
- Node v22.22.3. Python has no Pillow, numpy, scipy or playwright (use ImageMagick or `uv`).
- No chromium, google-chrome, chrome or firefox on PATH; no ~/.cache/ms-playwright listing. The task says not to install a browser.
- cloud_browser not tried yet; it may not open local files. Fallback: jsdom outside /workspace.

## Reference art (viewed)
- reference/lofi-sheet.jpg, 2720x1530. Multiply 2000x1125-view coordinates by 1.36.
- In that view: panels x=52..1948, y=328..802; dividers x~369, 684, 1000, 1315, 1630.
- Panels contain grid lines, a dithered ground line (y~700-715) and a flat shadow under the feet (y~745-768). Feet end around y~745-755.
- Feet and shadow overlap in y, so a plain crop will not separate them. Pixel size measured: 8.5 px, so the sheet is a 320x180 grid.

## Asset candidates (licence seen in search snippets only; open each source page before use)
CC0 as shown:
- https://opengameart.org/content/16x16-rpg-items-db32 (weapons, tools, food, potions, books, gems)
- https://opengameart.org/content/16x16-rpg-items (Jetrel)
- https://opengameart.org/content/simple-rpg-weapons-icon-16x16
- https://opengameart.org/node/96808 (AndHeGames, 32x32 creatures volume 3)
- https://opengameart.org/content/enemies-pack-ff6-style (Netherware; style named after a commercial game, check originality)
- https://opengameart.org/content/denzis-public-domain-art (32x32 monsters, items, tiles)
- https://opengameart.org/node/6591 (MoikMellah, 32x32 bat)
Not CC0 as shown: rpg-potions-16x16 (CC-BY-SA 3.0), 16x16-rpg-icons (CC-BY-SA 4.0), pixel-art-sprites-32x32 (CC-BY 3.0).
CC0 confirmed on all pages listed except enemies-pack-ff6-style (skipped, not opened). Only 16x16-rpg-items-db32 and node/96808 were used.

## Phases
1. DONE. assets/lofi-walk.png, 6 cells of 64x64, feet on y=61, head centred at x=30.
2. PART DONE. 27 icons, 8 monsters, 6 pets, assets/manifest.json, CREDITS.md.
   LEFT: 5 region backgrounds (~320x180: pine camp, frozen lake, ice cave, windy ridge, aurora summit); eggs, chest, coin; recolour to the navy palette; monsters have no larger boss sprites.
3. DOM-free rules module (src/) and node:test tests.
4. UI, battle scene, audio, onboarding, save/import, storage fallback.
5. Build script -> dist/index.html.
6. Test at 390px and desktop, sandboxed iframe, reload; fix faults.

## Commands
- Art (Pillow, numpy, scipy in a uv venv outside /workspace): `python tools/extract_lofi.py`, then `python tools/pack_assets.py <dir with unzipped db32 pack and creatures3.png>`. Both run from the project root.
- Proposed: `node build.mjs`, `node --test tests/`.
