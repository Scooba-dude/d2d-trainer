# Project: Vivint door-to-door training app (personal PWA)

## About me and how to work with me
- I sell home security door-to-door for Vivint. This app is only for me: one user, no logins.
- I'm not a professional developer. Whenever I have to do something myself (create an account, deploy, install the app on my phone), give me plain, numbered steps.
- I want to approve design decisions before you build. Before you write any code, read this whole spec and ask me up to 5 questions about anything unclear. Then propose a plan covering the tech stack, data storage, how the free text-to-speech will work, and the build phases. Wait for my OK.
- My phone: iPhone

## Platform
- Mobile-first web app that installs as a PWA ("Add to Home Screen") and opens full-screen like a native app. Everything works offline after the first load.
- Suggested stack, unless you have a good reason to use something else: Vite + React + TypeScript, IndexedDB through Dexie for storage, a simple chart library, and vite-plugin-pwa for the manifest and service worker.
- All data lives on my phone. There's no cloud sync, so add Settings > Export backup (JSON file) and Import backup. Request persistent storage with navigator.storage.persist().
- There are no API keys, so host the app as a static site on a free host (GitHub Pages, Netlify or Vercel). Give me the URL and steps to add the app to my home screen.

## Look and feel
- Background #000000, text #FFFFFF, pink #FF2D95 for highlights, borders, active states and chart lines. You can adjust the pink if contrast needs it.
- Bottom tab bar: Home (shows the three streaks) · Check-in · Routine · Learn. Settings opens from a gear icon on Home.
- Large fonts, tap targets of at least 48px, easy to use one-handed and readable in a car.

## Feature 1: End-of-day check-in
- Form with four whole-number fields (0 or more): Doors knocked, Sales, Houses entered, Scripts given. Use the number keypad on the phone.
- The date defaults to today, and I can change it to backfill a missed day.
- One check-in per date. Saving for a date that already has one updates it, after asking me to confirm.
- History list, newest first, with edit and delete.
- Four separate line charts, one per number, with dates on the x-axis. Range toggle: 7 days / 30 days / 90 days / All. Plot only the days I logged, so days off don't show up as zeros.

## Feature 2: Daily pre-knocking routine (15 minutes)

### Struggle areas
- A list of struggle areas I can add, edit, rename and delete. Each one has a name, a type (Script / Transitions / Rebuttals / Other) and the text I paste in.
- Examples of mine: "Not interested / I'm busy" objections, moving from small talk into the pitch, and getting from an objection back to the pitch.
- Deleting asks for confirmation and also removes that area's practice history.

### Turning my text into practice items (free, no API keys)
- This app uses no paid APIs and no API keys.
- I convert my text using my own Claude chat, then paste the result into the struggle area in this format:
  LINES
  (one line to memorize per row, in order)
  DRILLS
  Q: what the homeowner says, or the situation
  A: my exact response
- Add a "Copy AI instructions" button that copies a ready-made prompt for me to paste into Claude chat along with my text. The prompt tells Claude to return this exact format, keep my wording, and never invent rebuttals.
- If I paste plain text without the format, split it into lines by sentence automatically.
- Show me a preview I can edit before saving. When I edit later, keep the progress on lines that didn't change.

### The 15-minute session
- Start screen: I pick a focus area (default: the one with the most items due), then tap Start.
- Show a countdown for the whole session (15:00) plus the current phase and the time left in it. Pause and resume. Keep the screen awake during the session (Screen Wake Lock API). Give a short vibration or beep when the phase changes.
- Phase 1, 0:00 to 2:00, Review: show the focus area's full text once, scrollable. It moves on automatically at 2:00, or earlier if I tap "I'm ready".
- Phase 2, 2:00 to 10:00, Fading-cue recall: one line at a time. Show the cue for that line's current stage:
  - Stage 1: the full line
  - Stage 2: the first letter of each word, keeping punctuation ("Hi, I'm with Vivint" becomes "H, I w V")
  - Stage 3: no cue. Show only the previous line as context so I know where I am.
  I say the line out loud, tap Reveal to see the full line, then tap Got it or Missed. Lines come from the focus area first, then from lines due in other areas.
- Phase 3, 10:00 to 15:00, Objection drills: drills shuffled from all struggle areas, with due and often-missed ones first. Show the prompt. I answer out loud, tap Reveal to see the correct response, then tap Got it or Missed.
- When a phase runs out of time, finish the current card and then move on. If a phase runs out of cards before its time is up, go back through the cards, starting with the ones I missed.
- At 15:00, end with a summary: how many I got right and missed, which lines to work on, and what's due tomorrow.

### Spaced repetition
Write these as pure functions with unit tests. Put all the numbers in one config file so I can tweak them.
- Within a session: a missed card comes back after 2 or 3 other cards. A correct line comes back later at its next cue stage. A correct drill doesn't return in that session unless the queue runs out.
- Cue stages: Got it moves a line up one stage. Missed moves it back one stage. A line is done for the day once I get it right at Stage 3.
- Day to day (Leitner boxes): every item has a box from 0 to 5 and a due date. A line moves up one box when I get it right at Stage 3, and a drill moves up when I get it right. Any miss sends the item back to box 0. The next due date is today plus the box's interval: [1, 2, 4, 8, 16, 30] days.
- A line's starting stage in a new session depends on its box: box 0 starts at Stage 1, box 1 at Stage 2, and box 2 or higher at Stage 3.
- Introduce at most 8 new items per session so I don't get flooded.

## Feature 3: Learn (text-to-speech)
- Tracks: each has a title and text. I can paste new text or import a struggle area. When importing, read the lines in order, and read each drill as the prompt followed by the response. Add, edit, delete and reorder tracks.
- Generate the audio for free on my phone with kokoro-js (the open-source Kokoro voice model running in the browser). No API key. Download and cache the voice model once so it works offline after that. Save each track as an audio file my phone can play in the background (MP3, or M4A if that works better on my phone), and only regenerate it when the text changes. Let me choose a voice.
- Player: play/pause, next/previous, a playlist of the tracks I select, repeat one or repeat all, speed from 0.75x to 1.5x, and an optional sleep timer (off by default).
- Audio must keep playing when my screen is locked or the app is in the background, for example while I'm driving or sleeping. Use a real <audio> element, and use the Media Session API for lock-screen controls and the track title.
- Two things are risky: background playback (phones can stop audio from home-screen web apps) and how fast Kokoro can generate audio on my phone. Build a tiny proof of concept of both in Phase 1 and have me test them on my phone, including with the screen locked. If generation is too slow, tell me and suggest the next-best free option.
- As a playback fallback, add a "Download MP3" button for each track, plus one combined file for the playlist, so I can play the audio from my phone's own files or music app.

## Streaks
- Three separate streaks on the Home screen, each showing the current and best count:
  - Check-in: I saved a check-in for that date.
  - Routine: I finished a full 15-minute session that day.
  - Learn: I listened for at least 10 minutes that day (adjustable in Settings).
- Days follow my phone's local time. A streak stays alive until the day ends, so in the morning it still shows yesterday's count until I complete today.
- Settings: I can pick days of the week as off days, and those days don't break streaks (default: none).
- Calculate streaks from saved history instead of keeping a separate counter, and cover them with unit tests.

## Build phases
At the end of each phase, make sure it builds and runs, commit, give me a short checklist to test on my phone, and wait for my OK before the next phase.
1. Setup: project, theme, navigation, PWA install, storage, backup export/import, deploy, plus the two proofs of concept (locked-screen playback and Kokoro speed on my phone).
2. Check-in: form, history, charts, check-in streak.
3. Struggle areas: the paste-in format, the "Copy AI instructions" button, the plain-text fallback, and the preview/edit screen.
4. The 15-minute session, spaced repetition, and the routine streak.
5. Learn: Kokoro audio generation, player, background playback, download fallback, learn streak.
6. Polish: empty states, clear error messages (no internet on first load, voice model didn't download, paste format not recognized), and a final test on my phone.

## Out of scope
- No accounts, login, multiple users or cloud database.
- No paid APIs or API keys.
- Don't add anything that isn't in this spec without asking me first.

## Done means
- The app is installed on my home screen and opens full-screen.
- I can log a check-in in under 30 seconds and see it in all four charts.
- I can paste formatted text from Claude chat (or plain text), edit the practice items, and run a full 15-minute session where the lines I miss come back sooner.
- Audio made on my phone keeps playing with my screen locked, or the download fallback works.
- All three streaks update correctly, and the tests for spaced repetition and streaks pass.
