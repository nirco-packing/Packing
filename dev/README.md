# Packing dev folder

Everything here is public (GitHub Pages serves the whole repo). No personal data, backups or real names, only made-up test data.

## Release workflow

1. Edit `index.html` (the single source of truth; the user guide is the `#guideDlg` dialog inside it).
2. Add the new version at the top of `whatsnew.json`: `{"v": "3.1", "date": "YYYY-MM-DD", "notes": ["…"]}`. Short Hebrew lines.
   Versions are "MAJOR.MINOR" strings compared part by part (3.10 is newer than 3.9) and only ever go up.
3. `python3 dev/build.py`: stamps `const APP_VERSION = 'N.M', APP_DATE = 'dd.mm.yyyy'` into index.html from the newest
   whatsnew.json entry, writes `dev/version.json`, runs the release checks (production `SYNC_URL`, the update check and
   its loop guard, the localhost-only test hook, the service-worker bypass) and the leak check. Any problem: exit code 1.
4. `dev/tests/run_all.sh`: the whole Playwright suite. All tests must pass.
5. Commit and push to `origin` main. Phones show the install card on their next check.

`python3 dev/build.py --check` re-runs the checks without writing (it also fails if index.html changed after the build).

## How updates reach the phones

- `sw.js` is network-first (4 s timeout, then the offline copy). The update check (`index.html?upd=…`, `cache: 'no-store'`)
  and `whatsnew.json` bypass the service worker completely.
- The app checks on open, on every return to the app and every 10 minutes; a newer APP_VERSION shows the card.
  ⬇️ התקן saves and reloads with `?v=N.M` (a second try adds `&r=…`); at most two tries per version per session.
  Off the web (file://) the check is off.

## Leak check

`dev/leak_hashes.json` holds private terms only as salted SHA-256 hashes plus their lengths, never the text (same list as
the Yudale app). The build hashes every substring of those lengths in the published files and fails on a match. E-mail
addresses, phone numbers and IBAN-like numbers are blocked by pattern. Add a term with `python3 dev/build.py --add-private-term`.

## Tests (`dev/tests/`)

- `run_all.sh [filter]` runs every `*.test.js` against a local server on 127.0.0.1 and prints a pass/fail table.
- `lib.js`: static server, a "phone" = a Chromium context with a made-up two-person list seeded in its storage,
  all outside requests blocked; `window.__packing` (the app's insides) exists only when the app runs on localhost.
- Suites: `smoke` (360/412 × light/dark: console errors, overflow, contrast, settings, sync screen, guide), `items`
  (add to one or both suitcases, pack, move by edit and multi-select, WhatsApp file export/merge both ways), `update`
  (the install card: notes, אחר כך, install + "עודכן לגרסה", busy warning, loop guard, file://), `sync` (live sync:
  QR screen sticky + Wake Lock + close reason, one-time / expiring links, WebSocket both ways, HTTP fallback,
  offline edits + per-field merge, key replacement, switching lists, leave, file next to live sync, server holds
  only ciphertext).
- `sync` runs the real packing-sync Worker locally (Wrangler's test harness) from the sibling folder `../packing-sync`
  (or `PACKING_SYNC_DIR`, with its `npm install` done); without it those tests report "skipped". The app uses the
  local server only on localhost (localStorage `packingSyncServer`). Screenshots go to `SHOTS_DIR`
  (default `/mnt/user-data/outputs`).

Needs Node with Playwright and Chromium (`NODE_PATH=$(npm root -g)` is set by run_all.sh).
