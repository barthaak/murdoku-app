# Murdoku Scanner

A web app (PWA) plus Android app (Capacitor) to play Murdoku logic puzzles and to scan new ones from a photo
with Claude vision. Plain HTML/CSS/JavaScript in `web/`, no build step for the app itself.
The docs and the app's texts are in Dutch (the app also has English); answer the user in their own language.

## Someone just cloned this and asks how to get it working

Walk them through [docs/installatie.md](docs/installatie.md), step by step. It is the setup guide. Summary:

1. **Own fork on GitHub** (step 1): the Fork button; updating is Sync fork. Cloudflare must be connected to a repo
   they own. If they have access to the private puzzle repo (the book's puzzles), its README replaces steps 1-2:
   a private copy of that repo, from which Cloudflare builds with `bash build.sh` (it fetches this code).
2. **Cloudflare Pages + Access** (step 2, details in [docs/cloudflare-hosting.md](docs/cloudflare-hosting.md)):
   build command `npm run vendor:sdk`, output `web`, `NODE_VERSION=22`. Access (the login) **right after** the
   first deploy: until then the site is public.
3. **Sync** (step 3): a fine-grained GitHub token with only **Gists: Read and write**. The app creates the gist
   itself; nobody makes one by hand. Either per device in ⚙ Instellingen, or once as secret `GIST_TOKEN` on the
   Pages project.
4. **Profiles** (step 4): the app asks "Wie speelt er?" on first start; more via the 👤 button.
5. **Devices** (step 5): the site installed as an app, the Android APK (`scripts/build-android.ps1`), or local
   only (`scripts/serve.ps1`, http://localhost:8765).
   There are three versions: the website (Cloudflare), the Android app, and an iOS app (IPA via GitHub Actions +
   AltStore). The iOS app is **not really tested**: on iPhone/iPad recommend the website added to the home screen.
6. **Anthropic API key** (step 6), only to scan photos: their own key from console.anthropic.com, with a monthly
   limit, entered in ⚙ Instellingen.

Which steps they need depends on what they want: just playing on one computer needs only Node and
`scripts/serve.ps1`; playing on a phone needs the site (2) or the APK (5); several devices need sync (3);
scanning needs a key (6). Ask what they want before running through everything.

How to help:
- You can run the local parts: `npm install`, `scripts/serve.ps1` / `serve.sh`, `scripts/build-android.ps1` /
  `build-android.sh`, git commands for step 1 (with the names they give you).
- Account steps (GitHub, Cloudflare, Anthropic sign-ups, creating tokens and keys, billing) are theirs to do in
  their browser: tell them exactly where to click, from the guide.
- **Never ask for, write down, or commit a key or token.** They go only into the app's settings (stored on the
  device) or into Cloudflare as a secret. Not in a file in this repo, not in chat.
- **Never add the book's puzzles or chapter rules to this repo** (public; they are under the makers' copyright).
  They live in the private puzzle repo (see `scripts/puzzles.mjs`); a site with them stays behind Cloudflare Access.

## Tools

- Node 22+ for everything; Java 21 and the Android SDK (both come with Android Studio) for the Android app.
- `scripts/dev-env.ps1` finds them (an own `..\tools\env.ps1` next to the repo if there is one, else Android
  Studio's standard places) and says what is missing; the other scripts load it.
- All build output goes **outside** the repo, to `../builds`.
- The book's puzzles: `scripts/puzzles.mjs` finds them ($MURDOKU_PUZZLES, else `web/puzzles`, else the puzzle repo
  next to this one, `../murdoku-puzzles/puzzles`); serve and all builds use it. Without puzzles the app still works.

## Code map

- `web/js/app.js` screens and navigation · `game.js` the play screen · `editor.js` puzzle editor
- `web/js/solver.js` rules, solver, uniqueness check · `explain.js` the hint engine (`nextHint`)
- `web/js/scan-example.js` the one worked example per scan (smallest checked puzzle of the chosen chapter, else a
  made-up general one)
- `web/js/photo-grid.js` finds the board in a photo and straightens it (plain image processing): the close-up
  sent to Claude next to the photo
- `web/js/scanner.js` photo → puzzle JSON (Claude vision, the Anthropic SDK bundled into `web/vendor` by
  `npm run vendor:sdk`, which is git-ignored); also the free route through the user's own Claude app (the prompt
  to paste, the pasted answer checked by the solver, the repair text to take back)
- `web/js/storage.js` localStorage (puzzles, progress per profile, settings) · `sync.js` GitHub-gist sync
- `web/js/chapters.js` chapter logic; the book's chapters and general rules are data in
  `web/puzzles/chapters.json` (book content, kept with the puzzles; without it the app knows no book chapters
  and shows a made-up example puzzle when there are no puzzles either)
- `web/js/i18n.js` all texts, NL and EN (add both) · `web/puzzles/` the puzzles (git-ignored: from the puzzle repo), format in
  [docs/puzzle-format.md](docs/puzzle-format.md)
- `functions/api/gh` Cloudflare Pages Function: sync through the site with the `GIST_TOKEN` secret (only behind
  Cloudflare Access)

## Conventions

- Bump the version on every change: `package.json` (line 3) and `package-lock.json` (lines 3 and 9).
- A push to `main` runs the workflow **Update site** (`.github/workflows/deploy-hook.yml`): with the secret
  `CLOUDFLARE_DEPLOY_HOOK` it rebuilds the owner's Cloudflare site (built from the puzzle repo); without it, nothing.
- Check a change in the running app (`scripts/serve.ps1`), not only by reading the code.
- Settings (API key, tokens) never leave the device; keep it that way in any change.
