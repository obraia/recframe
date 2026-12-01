<p align="center">
  <img src="resources/icon.png" width="128" height="128" alt="RecFrame icon" />
</p>

<h1 align="center">RecFrame</h1>

<p align="center">
  A Chromium-based browser for recording polished screen captures of web apps, with a built-in
  video editor.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/platform-macOS-lightgrey.svg" alt="macOS" />
  <img src="https://img.shields.io/badge/Electron-45-47848f.svg" alt="Electron 45" />
</p>

![RecFrame recording a web app](docs/screenshots/recording.png)

Pick a device (desktop, phone, tablet or a social media format) and browse your app as usual. Then
hit record. RecFrame captures the page itself at the exact output resolution, with no browser
chrome or window borders, and logs every mouse move, click, scroll and key press. The editor turns
that log into a smooth synthetic cursor with click ripples. It also handles cuts, speed changes,
transitions, framing and extra media, and exports to MP4 or WebM.

> The interface speaks English, Spanish and Brazilian Portuguese. It follows the system language,
> and you can switch it from the header.

## Features

- **Device emulation**: viewport size, pixel density, touch, mobile user agent. Presets for
  desktop (Full HD, 4K, MacBook 16:10…), phones, tablets and social formats (1:1, 4:5, 9:16), plus
  custom sizes.
- **Pixel-exact recording**: the page is captured at the preset's size, up to 2× the size it is
  shown on screen, and encoded to H.264/AAC on the hardware encoder at 30 or 60 fps. WebGL-heavy
  pages still record smoothly.
- **Clean cursor**: the system cursor is never baked into the video. While you record, a
  click-through overlay shows the cursor the page asks for (pointer, grab, text, resize, busy…),
  using the native macOS images. The editor draws the same cursor back in, smoothed, with click
  effects. You can tune or turn it off per project.
- **Privacy**: keys typed into password and card fields are masked in the event log.
- **Video editor**:
  - multi-track timeline with trimming, splitting and speed;
  - transitions, rotation, flipping and cropping;
  - per-track volume and mute, undo/redo;
  - imported videos, audio and images;
  - saves the edit as a project to continue later (<kbd>⌘S</kbd>);
  - exports to MP4 (H.264) or WebM (VP9).
- **Recordings library**: saved projects and takes; rename, reveal in Finder, move to trash.
- **Three languages**: English, Spanish and Brazilian Portuguese, menus included.

## Screenshots

| | |
|---|---|
| ![Browser with device presets](docs/screenshots/browser.png) | ![Phone preset](docs/screenshots/mobile.png) |
| **Browser**: pick a device; the panel shows the exact output size. | **Phone preset**: touch, pixel density and mobile user agent. |
| ![Recordings library](docs/screenshots/library.png) | ![Video editor](docs/screenshots/editor.png) |
| **Library**: every take, at its own size and format. | **Editor**: timeline, soundtrack, cursor and click effects. |

The app shown in the screenshots is a mock dashboard with made-up data
([scripts/fixtures/showcase.html](scripts/fixtures/showcase.html)). `pnpm screenshots` regenerates
the screenshots.

## Requirements

- Node.js 22+ and [pnpm](https://pnpm.io/).
- Developed and tested on **macOS**. Other platforms should run, but the native cursor images are
  macOS-only and fall back to built-in ones elsewhere.
- `ffmpeg`/`ffprobe` on the `PATH`, only for the end-to-end test.

## Getting started

```bash
pnpm install
```

```bash
pnpm dev
```

| Script | What it does |
|---|---|
| `pnpm dev` | Runs the app with hot reload |
| `pnpm build` | Builds main, preload and renderer into `out/` |
| `pnpm start` | Runs the built app |
| `pnpm typecheck` | Type-checks the main and renderer projects |
| `pnpm smoke` | Builds, then runs the end-to-end test |
| `pnpm screenshots` | Builds, then regenerates the README screenshots |
| `pnpm dist` | Builds `RecFrame.app`, a `.dmg` and a `.zip` in `dist/` |

### Building the app

```bash
pnpm dist
```

This packages the app with [electron-builder](https://www.electron.build/) (settings in
`electron-builder.yml`). It writes `dist/mac-arm64/RecFrame.app`, `dist/RecFrame-<version>-arm64.dmg`
and a `.zip` of the app, for the Mac's own architecture.

The app is signed ad hoc, not with an Apple Developer ID, and is not notarized. It runs on the Mac
that built it. On another Mac, macOS blocks the first launch of a downloaded copy. Try to open it
once, then go to **System Settings → Privacy & Security** and choose **Open Anyway** next to the
RecFrame message. (On macOS 15 and later, right-click → Open no longer skips this check.)

Ready-made builds are on the [Releases](https://github.com/obraia/recframe/releases) page.

Under `pnpm dev`, the Dock shows "Electron": the name comes from the Electron binary in
`node_modules`, not from the app. The packaged app shows "RecFrame".

## Using it

1. Type the address of the app you want to record (for example `http://localhost:5173`).
2. In the side panel, pick a device, the frame rate, whether to record sound, and a countdown. The
   panel shows the real output size. It warns you when the window is too small for full quality.
3. Press **Record**, or <kbd>⌘⇧R</kbd> from anywhere in the app. Use the page, then stop with the
   same shortcut.
4. The take opens in the **Recordings** library. Open it in the editor, adjust it and export. To
   come back to an edit later, **Save** it as a project: it shows up above the takes.

Recordings are stored in `~/Movies/RecFrame/<take>/`:

- `video.mp4`;
- `events.json`, the input log in seconds from the first frame;
- `poster.jpg`;
- `meta.json`.

Saved projects are in `~/Movies/RecFrame/Projects/<id>.json`. Like imported media, the recordings
and files a project uses are referenced where they live, not copied. A project whose media was moved
to the trash opens again once it is restored.

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| <kbd>⌘⇧R</kbd> | Start / stop recording |
| <kbd>⌘L</kbd> | Focus the address bar |
| <kbd>⌘R</kbd> | Reload the page |
| <kbd>⌘⌥I</kbd> | DevTools for the recorded page |
| <kbd>Space</kbd>, <kbd>S</kbd>, <kbd>Delete</kbd>, <kbd>←</kbd>/<kbd>→</kbd>, <kbd>⌘Z</kbd> | Editor: play, split, delete, step one frame, undo |
| <kbd>⌘S</kbd> | Editor: save the project |

## How it works

```
┌─ Window ─────────────────────────────────────────────────────────────┐
│ address bar                                          │ side panel:   │
│ ┌─ WebContentsView (the page) ──────────────┐        │ device, fps,  │
│ │ emulated through DevTools: viewport, DPR, │        │ sound,        │
│ │ touch, user agent; scaled down to fit     │        │ Record        │
│ │ preload: logs mouse, clicks, keys, cursor │        │               │
│ └───────────────────────────────────────────┘        │               │
└──────────────────────────────────────────────────────────────────────┘
   tab capture (getDisplayMedia → the page alone, at an exact HiDPI step)
   → MediaRecorder (H.264/AAC, hardware) → fragmented MP4 on disk → remuxed MP4
   → ~/Movies/RecFrame/<take>/video.mp4 + events.json + meta.json
```

The details, and why each piece works the way it does, are in
[docs/architecture.md](docs/architecture.md).

## Project layout

```
src/
  main/            Electron main process
    index.ts         window, menu, IPC, media:// protocol, capture hand-off
    page.ts          the recorded page: WebContentsView, device emulation, recording lock
    cursorOverlay.ts click-through window drawing the cursor while recording
    cursors.ts       native macOS cursor images (rasterized and cached)
    takes.ts         recordings on disk, media:// serving with Range support
    imports.ts       registry of imported media files
    i18n.ts          menu and file dialog strings
  preload/
    ui.ts            window.recorder API for the app UI
    page.ts          input and cursor logging inside the recorded page
    overlay.ts       cursor overlay window
  renderer/src/
    browser/         address bar, device presets, record panel
    recording/       capture and MediaRecorder pipeline
    library/         recordings grid
    editor/          timeline, preview player, cursor rendering, export
    i18n/            UI strings: en.ts, es.ts, pt-BR.ts
  shared/types.ts    types shared by every process
scripts/
  smoke.mjs          end-to-end test (Playwright driving Electron)
  screenshots.mjs    README screenshots
  fixtures/          test page (demo.html) and mock dashboard (showcase.html)
resources/icon.png   app icon (Dock and window)
build/               icon.icns / icon.ico / icon.png for packaging
electron-builder.yml packaging settings (pnpm dist)
docs/                architecture notes, screenshots, GitHub social preview
```

## End-to-end test

```bash
pnpm smoke
```

The test starts the app with a temporary profile and recordings folder. Then it:

- records `scripts/fixtures/demo.html` with clicks, cursor changes and typing in a password field;
- checks the video with `ffprobe` and the event log, including that the password was masked;
- checks the cursor overlay while and after recording;
- imports media, then opens the take in the editor and exports it;
- saves the edit as a project, reopens it from the library and saves a change on close.

Environment variables:

- `PRESET="Celular 6,1"` records with another preset, matched by its Portuguese label (default:
  `Full HD`). The test runs the UI in Portuguese; the screenshots script runs it in English.
- `TOUCH=1` sends real touch events instead of mouse input.

## Known limitations

- Changing a clip's speed also shifts the pitch of its sound in the export. The preview keeps the
  pitch.
- Clicks inside iframes are not logged, because the preload only runs in the main document.
- No automatic zoom on clicks, keystroke overlay, microphone narration or background frame yet.
  The event log already stores what those features need.

## License

[MIT](LICENSE) © 2026 Bryan Diniz

## Acknowledgements

Built with [Electron](https://www.electronjs.org/), [electron-vite](https://electron-vite.org/),
[React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/),
[Mediabunny](https://mediabunny.dev/), [Zustand](https://zustand.docs.pmnd.rs/) and
[Lucide](https://lucide.dev/).
