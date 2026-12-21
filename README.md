# Kettle — workout tracker

A mobile-first PWA for a 4-day Upper/Lower hypertrophy split with double progression.
Plain HTML/CSS/JS with no build step. All data lives in `localStorage` on your phone.

**Live:** https://tylerkee1.github.io/kettle/

<img src="docs/screenshot.png" width="320" alt="Kettle workout screen">

## Files
| Path | What it is |
|---|---|
| `index.html` | App shell |
| `css/app.css` | All styles |
| `js/data.js` | **Seed data**: exercise library (cues, mistakes, muscles), routine, and history |
| `js/store.js` | Persistence plus the logic for double progression, PRs, weekly volume and the bodyweight rolling average |
| `js/coach.js` | Stall detection, plates and warm-up ramps, PR marks, automatic calorie target |
| `js/figures.js` | Animated SVG exercise illustrations (a posable figure, start ⇄ end) |
| `js/charts.js` | Tiny SVG line chart with a tap/drag readout |
| `js/app.js` | Screens: Workout, Progress, Food, Body, Plan, plus the sheets and the rest timer |
| `js/focus.js` | Workout mode, full-screen rest, the PR moment and the finish story |
| `js/ai.js`, `js/chat.js` | Coach: the Claude connection with its read-only tools, and the chat screen |
| `js/recap.js`, `js/icons.js` | Weekly recap and the story player; line icons |
| `js/foods.js`, `js/nutrition.js` | Built-in foods, food log, macro goals, XP and streaks |
| `js/online.js` | Food search and barcode lookup via [Open Food Facts](https://world.openfoodfacts.org) (free, no key) |
| `js/scanner.js`, `js/vendor/` | Camera barcode scanning (native BarcodeDetector, or the bundled MIT-licensed zxing reader on iPhone) |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA (offline + home-screen install) |

## Cloud sync (optional)

Workout → Plan → ⚙︎ → **Cloud sync**. Paste a GitHub token that has only the `gist` scope, and Kettle keeps a copy of all data in a secret gist (`kettle-sync.json`) in your account. It syncs on open and a few seconds after every change; if two devices both changed since the last sync, workouts, food entries and weigh-ins are merged rather than overwritten. The token stays on the device. Code: `js/sync.js`.

## Weekly recap notification (optional)

Workout → Plan → ⚙︎ → **Weekly recap notification**. It needs Cloud sync and the app installed on the Home Screen (iOS 16.4+). The phone saves its push address and a signing key next to the sync data (`kettle-push.json`), and `.github/workflows/weekly-recap.yml` sends the notification on Saturdays at 8 AM in the phone's time zone. The workflow finds the gist through the repository secret `KETTLE_GIST_ID`; without it, it does nothing. **Actions → Weekly recap → Run workflow** sends a test. Code: `js/push.js`, `.github/scripts/weekly-recap.mjs`.

## Coach (optional)

The Coach tab answers questions about your training, food and fitness with Claude (Opus 5.6 or 5.5). There is no server: paste your own [Anthropic API key](https://platform.claude.com/settings/keys) and the phone talks to `api.anthropic.com` directly with the official SDK (`js/vendor/anthropic-1.24.0.js`). The key and the chat stay on the device and are left out of cloud sync and exports. Each question sends a short summary of the log, and Claude can look up more through read-only tools; it can't change anything. Set a monthly spend limit in the Console.

Never put an API key in this repository: the site is public.

## Workout mode
**Start workout** shows one exercise at a time. Swipe to move between exercises, tap a set to correct it, and use **⋯** for everything else. The list button returns to the full list.

## Changing a workout on the day
On the Workout tab, tap **⋯** on any exercise to **swap** it for another one (today only), **skip** it, set a **next-time target**, or make a swap **permanent** in the plan. **+ Add exercise to today** adds a one-off exercise.

## Logging food
On the Food tab, tap **+ Add food** on a meal. Search your foods and the online database, or tap the **barcode button** to scan a package. Anything you pick or scan is saved to **My foods**, so next time it shows up instantly, even offline. If a database entry is wrong, tap it and choose **Fix this food**.

## Run locally
```bash
python3 -m http.server 8000   # then open http://localhost:8000
```
(Opening `index.html` directly with `file://` won't work because ES modules and the service worker need http.)

## Deploying updates
After changing any file, bump `VERSION` in `sw.js` (e.g. `kettle-v15`) and `APP_VERSION` in `js/app.js`. Phones then fetch the new version.
The app checks for updates whenever it comes to the foreground and reloads itself once a new version is ready. The version number is shown at the bottom of the Plan screen.

## Backups
Workout → Plan → ⚙︎ → **Export JSON** (shares or downloads a file). **Import JSON** restores it on any device.
