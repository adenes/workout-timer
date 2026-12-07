# Cadence — Workout Timer

A straightforward, mobile-first interval workout timer webapp built with semantic HTML, vanilla CSS, and modular ES6 JavaScript.

## Features

- **Quick Workout Setup**: Configure active time, rest time, rounds, cycles, plus optional get-ready countdown and cycle rest via large touch-friendly steppers or direct input.
- **Optional Round Titles**: Name each round (e.g. *Push-ups*, *Squats*, *Plank*) to see the active exercise and an **Up Next** preview during rest intervals.
- **Save & Load Sessions**: Save, update, load, and delete custom workout presets in `localStorage` (comes with three ready-to-use starter templates).
- **Mobile Screen Wake Lock**: Keeps the screen awake during active workouts using the native Screen Wake Lock API (with automatic `visibilitychange` re-acquisition) and a silent looping inline video fallback for older mobile browsers.
- **Installable Offline PWA**: Includes a Web App Manifest, adaptive/Apple Touch PNG icons, an offline-first Service Worker (`sw.js`) with update notifications, and in-app install support for Android, desktop Chromium, and iOS Safari.
- **Audible Notifications**: Zero-dependency Web Audio API tone synthesizer plays distinct cues at the end of every countdown (Active start, Rest, Cycle Rest, Workout Complete) plus optional 3-2-1 warning pips and haptic feedback.
- **Drift-Free Timing**: Driven by monotonic wall-clock timestamps so mobile browser throttling never introduces timing drift.

## Running Locally

```bash
npm run dev
```

Then open `http://localhost:4173` (or deploy the static files directly to GitHub Pages, Netlify, or Vercel — no build step required).

## Running Tests

```bash
npm test
```
