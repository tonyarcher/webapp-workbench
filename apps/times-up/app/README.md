# Times Up

The `times-up` workspace powers Times Up.

Times Up is a private feed reader. The UI stores reading state in IndexedDB;
feeds are fetched through the Blood API. `AGENTS.md` has the engineering rules.

## Getting started

```bash
npm install
npm run dev        # Vite dev server
npm test           # smoke tests
npm run build      # typecheck + production build
```

## Install on Windows

The app is a PWA (manifest + service worker), so Chrome and Edge can install it as a
standalone desktop app from the browser.

```bash
npm run build
npm run preview    # serve the build at http://localhost:4173
```

If 4173 is already taken by another app, `vite preview` picks the next free port
(e.g. 4174) â use that URL for the steps below.

- **Chrome / Edge**: open http://localhost:4173, then use the install icon in the address
  bar if offered (or `â®` â _Install Times Up_). It launches from the Start menu /
  taskbar, runs in its own window, and works offline once loaded.
- **Firefox**: open the app in the browser; desktop Firefox doesn't offer the manifest
  install flow.

Notes:

- Installability requires a secure context â use `http://localhost` or HTTPS.
- `npm run build` generates `dist/sw.js` from `scripts/sw.template.js`, precaching
  every hashed bundle automatically â no cache-version constant to bump by hand, and
  fresh installs work fully offline on the first relaunch.
- Offline you get the app shell plus everything already stored in IndexedDB; feed
  syncing and article images still need a network.
- **Platform limits.** iOS Safari has no install prompt: use Share â Add to Home
  Screen, and web push only works in the installed home-screen app (iOS 16.4+).
  The app-icon badge needs the Badge API (Chromium); elsewhere Times Up draws
  the count over the favicon. Periodic background sync needs browser permission
  and only runs about every 12 hours; because sign-in access tokens live
  15 minutes, closed-tab refresh usually happens on a push wake shortly after
  a session instead â the open tab's foreground sync loop stays authoritative.
- If you change the icon design, update the icon files in
  `apps/times-up/app/public/` (`favicon.svg`, `icon-192.png`, `icon-512.png`).

## Features

A sidebar of folders with collapsible sources and unread counts; a headline list
sorted by hot, newest, or oldest with infinite scroll, an unread-only filter,
mark-all-read, and starring; inline article reading; a settings dialog for theme
(light, dark grey, lights-out OLED), adding a feed, and OPML import and export;
a Daily Brief in the sidebar; and a per-article summarize button. Ranking is
local â syndication and feed-reported comment counts drive a hot sort, with no
external ranking API.

## AI summaries

The Daily Brief and per-article summaries use Chrome's on-device Prompt API
(`LanguageModel`, with a fallback to the older `window.model` / `window.ai`
APIs). No network calls are made; the model runs on-device. This is not the cloud
"Ask Gemini" button, and downloading Gemma in `chrome://components` is not enough
by itself.

This needs a recent Chrome on `https://` or `http://localhost`, with the
on-device-model and prompt-api flags enabled. Confirm with
`await LanguageModel.availability()` in DevTools; if it is unavailable the UI
shows diagnostics. Feed fetching goes through the Times Up API; the on-device
model still runs in the browser.
