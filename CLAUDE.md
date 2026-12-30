# Packing: standing rules

Hebrew, right-to-left packing-list PWA for two people (the owner and his wife), each on their own phone. Single file
`index.html` (the master and single source of truth, including the in-app user guide `#guideDlg`) plus `sw.js`,
`packing.webmanifest`, icons and `whatsnew.json`. Served by GitHub Pages from this public repo at
https://nirco-packing.github.io/Packing/. Everything committed here is public.
(`user_guide_he.html` in this repo is an old guide of a different app and is not linked from Packing.)

Live sync goes through the private repo `nirco-packing/packing-sync` (Cloudflare Worker,
https://packing-sync.nirco-mail.workers.dev, built in as `SYNC_URL`). The file sync over WhatsApp stays as a backup.

## Release workflow (every change)

1. Reply to the user in English. Explain the plan first and wait for the go-ahead before writing code.
2. Edit `index.html` (and the guide inside it, `#guideDlg`, when behaviour changes).
3. Add the new version at the top of `whatsnew.json`: `{"v": "3.1", "date": "YYYY-MM-DD", "notes": ["…"]}`
   (version = "MAJOR.MINOR" string, compared part by part, only ever up; short Hebrew user-facing notes).
4. `python3 dev/build.py` (stamps APP_VERSION / APP_DATE from whatsnew.json, release checks, leak check). Must print BUILD OK.
5. `dev/tests/run_all.sh` must pass completely (the live-sync tests run the real Worker from `../packing-sync`).
   Tests must pass before every push, no exceptions.
6. Commit, then push to `origin` main. Pages publishes within a minute or two.
7. Phones see the release through the in-app card (🔄 גרסה N זמינה · ✨ מה חדש · ⬇️ התקן · אחר כך); nothing reloads without a tap.

Details: `dev/README.md`.

## Rules

- Reply to the user in English (the app and the guide are in Hebrew).
- Two users, two phones. Main devices: Samsung S26-class Android phones (Chrome, installed PWA). Check 360 and 412 px
  widths, light and dark, contrast ≥ 4.5:1.
- Never commit backups, exported list files, or private names (people, places, bookings). Made-up names only, in test
  fixtures and in screenshots. The leak check in `dev/build.py` must stay on; add private terms only as hashes
  (`python3 dev/build.py --add-private-term`).
- Never break stored data: older lists, files and backups must keep loading (`cleanItem`, `cleanUsers`, `cleanBags`,
  `cleanSync`, `upgradeIds`); the user's real list lives only on the phones (and encrypted on the sync server).
- `SYNC_URL` is always the production server; a test server is used only when the app runs on localhost.
- Keep the live-sync messages compatible with packing-sync (see its README); phones in the field run older versions.
