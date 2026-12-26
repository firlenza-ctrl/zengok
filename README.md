# ZenGok

**A quiet, no-account browser space for breathing & sound**

Free guided breathing, ad-free browser ambient sounds with a 60s sleep fade-out, and local-only journaling. No account, no tracking, works offline.

Live site: **[https://zengok.com](https://zengok.com/)**

ZenGok is a calm, offline-ready web tool built with zero frameworks and zero tracking cookies. It includes five guided breathing timers (4-7-8, Gentle 4-6, Box 4-4-4-4, Resonance 5-5, Physiological Sigh) with optional eyes-closed audio cues, 17 ad-free browser-synthesized ambient soundscapes (brown/pink noise, rain, stream, warm bowl drone, two-layer mixer, up to 3-hour sleep timer with a smooth 60-second fade-out), 5-4-3-2-1 grounding, and a browser-only reflection journal with a non-punitive 28-day state grid and .txt export.

## Features

- **No sign-up · No tracking cookies · No streaks · Works offline**
- **Zero dependencies**: plain HTML, CSS, vanilla ES modules, and inline SVGs (~140 KB total, no build step).
- **Guided breathing**: five patterns — 4-7-8, Gentle 4-6 (default, no holds), Box 4-4-4-4 (with skip-holds toggle), Resonance 5-5, and Physiological Sigh — with a 19-second single-clock `requestAnimationFrame` 4-7-8 homepage ring, optional eyes-closed audio cues, Spacebar pause, and Screen Wake Lock.
- **100% browser-synthesized audio**: 17 tracks (Warm Bowl Drone, Still Horizon, Lakeside Breeze, Soft Rain, Mountain Stream, Evening Calm, Fireplace, Distant Thunder, Quiet Library, Ocean Waves, Brown Noise, Pink Noise, Soft Fan, Deep Rest, Quiet Drift, Warm 432 Hz, Grounded 174 Hz) with a two-layer mixer, gentle 35% start with 1.5s fade-in, timers up to 3 hours or continuous play, and a smooth **60-second fade-out**. No MP3 files — every sound is generated with the Web Audio API.
- **5-4-3-2-1 grounding**: a step-by-step sensory exercise to come back to the present moment.
- **Local-only Journal**: 30 rotating daily quiet questions, a non-punitive 28-day state grid (`Settled` / `Lighter` / `Still busy` — blank days simply rest), auto-saved drafts, one-click `.txt` export, and one-click Clear browser data.
- **Float a light**: leave a quiet intention on still water, kept privately in your browser. (Sending a sealed light link uses the live site's API; on a static self-host that one action will simply report it cannot connect.)

## Privacy

No account, no tracking, no analytics in this client. Your journal and settings live only in your own browser storage on your device — export them as `.txt` or erase them anytime with Clear browser data. Nothing you write is sent anywhere unless you explicitly choose to send a light link on the live site.

## Run Locally or on GitHub Pages

No `npm install` or build step required. Because this uses ES modules and a Service Worker, serve it over HTTP(S):

```bash
# Python 3
python3 -m http.server 8080

# Or Node.js
npx serve .
```

Then open `http://localhost:8080`. To host on **GitHub Pages**, push this folder to a repository and enable Pages from the `main` branch root (`/`).

## How to Test Offline Mode (Breathing + All 17 Sounds)

Because all 17 soundscapes and breath cues are generated mathematically via the Web Audio API (no external MP3 files), everything works offline once loaded once:

1. Open the app while online so `sw.js` caches the core static files.
2. In Chrome/Edge DevTools (`F12`) → **Network** tab → switch throttling from `No throttling` to **Offline** (or turn on Airplane Mode on mobile after adding to Home Screen).
3. Reload the page: the 4-7-8 breathing timer, eyes-closed audio cues, all 17 ambient soundscapes, two-layer mixer, and local Journal all continue working with zero network access.

## What We'd Love Help Testing

If you try this on your own device, bug reports and PRs are especially welcome for:

- **iOS Safari / Mobile Chrome Web Audio**: Does audio fade in cleanly on first tap and stay smooth when switching tabs or locking the screen?
- **Sleep Timer 60-Second Fade-Out**: Does the final minute dissolve smoothly without clicks or sudden drops?
- **PWA Offline & Add to Home Screen**: Does launching from the home screen in Airplane Mode load cleanly?
- **Screen Wake Lock**: Does your mobile screen stay awake during an active breathing or silent timer session, and release normally when paused?
- **Accessibility & Keyboard Navigation**: Focus visibility, `Space` pause/resume on Breathing, screen reader labels, and `prefers-reduced-motion`.

Please open an Issue with your device, OS, and browser version!

## Disclaimer & License

ZenGok offers general mindfulness, ambient sound, and personal reflection tools for everyday well-being. It is not medical care and not a substitute for professional help.

Licensed under **GNU AGPL-3.0** — see [LICENSE](./LICENSE).
