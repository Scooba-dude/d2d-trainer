# D2D Trainer

Personal door-to-door sales training PWA for one user. The full spec is in [SPEC.md](SPEC.md); follow it exactly and don't add features that aren't in it without asking.

## Working with the owner
- Not a professional developer. Anything they must do themselves (accounts, deploys, phone install) gets plain numbered steps.
- Phone: **iPhone** (Safari, installed to Home Screen). No vibration API on iOS: use a short beep. Test assumptions against iOS WebKit, not Chrome.
- Work in the phases listed in SPEC.md. At the end of each phase: build, test, commit, push, give a short phone checklist, and wait for their OK before starting the next phase.
- Decisions already made: GitHub Pages hosting; only in-app listening counts toward the Learn streak; the 8-new-items limit is shared by lines and drills in a session; a routine counts for the day it started if it reaches 15:00 (pauses allowed); backups exclude generated audio.

## Tech
- Vite + React + TypeScript, Dexie (IndexedDB), vite-plugin-pwa, Vitest. Node is installed at `~/.local/node/bin` (not on the default PATH): prefix commands with `export PATH="$HOME/.local/node/bin:$PATH"`.
- `npm test`, `npm run build`, `npm run dev`. The app is served under `/d2d-trainer/` (see `BASE` in vite.config.ts).
- Navigation is hash-based (`src/lib/route.ts`). Dates are local `YYYY-MM-DD` keys (`src/lib/dates.ts`).
- Kokoro TTS runs in `src/workers/kokoro.worker.ts`. ONNX runtime files are copied to `public/ort/` by `scripts/copy-ort.mjs` (runs before dev/build) so the voice works offline.
- `public/lab/*.mp3` are spoken markers recorded with macOS `say` by `npm run lab-audio`; they're committed.
- The built-in preview browser can't register service workers; offline behaviour has to be checked on the phone.
