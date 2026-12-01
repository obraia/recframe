# Architecture

RecFrame is an Electron app with three kinds of web contents:

- **The app UI** (`src/renderer`, preload `src/preload/ui.ts`): a React app with the browser
  screen, the recordings library and the editor. It talks to the main process through
  `window.recorder` (typed in `src/shared/types.ts`).
- **The recorded page** (`src/main/page.ts`, preload `src/preload/page.ts`): a `WebContentsView`
  placed over the browser screen. The page's own scripts never see RecFrame. The preload runs in
  an isolated world and only reports input.
- **The cursor overlay** (`src/main/cursorOverlay.ts`, preload `src/preload/overlay.ts`): a
  transparent, click-through window that exists only while recording.

## Device emulation

The page is emulated at the preset's CSS size through the DevTools protocol
(`Emulation.setDeviceMetricsOverride`). The same call sets the pixel density and the mobile flag.
A mobile preset also gets touch emulation and an Android Chrome user agent.

The page is then shown scaled down to fit the window. `dontSetVisibleSize: true` matters here.
Without it, every re-application of the emulation (resize, preset change) resizes the native view
behind Electron's back. That left a black box after moving the window.

On mobile presets, turning mouse input into touch events is **off by default**. Chromium's touch
emulator draws its own cursor, which ignores CSS and would end up in the video. Users who need
real touch events can turn it on in the record panel ("Converter o mouse em toque").

## Recording

`src/renderer/src/recording/recorder.ts`

1. **Arming the capture.** The renderer asks the main process to begin a take. The main process
   arms `setDisplayMediaRequestHandler`, so the next `getDisplayMedia()` call is answered with the
   page's main frame (tab capture), with its audio.
2. **Picking the scale.** Tab capture renders the view as it is on screen, at a HiDPI scale of 1,
   1.25, 1.5, 1.75 or 2. So the on-screen scale of the page is snapped (`captureFriendlyScale` in
   `page.ts`): view size × one of those steps equals the video size exactly. For example, Full HD
   shown at 66.7% × 1.5 gives 1920×1080. No resampling is needed. The video can therefore be at most
   2× the size the page is shown at. The record panel shows the real output size and warns when the
   window is too small.
3. **Waiting for the capture to settle.** The first frames of a tab capture arrive at 1×, and only
   then at the HiDPI scale. `MediaRecorder` keeps the size of the first frame it gets. So the
   recorder reads frames from a clone of the track until they reach the asked width (`settle()`).
4. **Encoding.** Chromium's `MediaRecorder` encodes H.264/AAC on the hardware encoder, inside the
   capture pipeline. Frames never pass through JavaScript.

   An earlier version encoded with WebCodecs from JavaScript. On WebGL-heavy pages it dropped to
   about 2 fps, because the page and the encoder fought over the GPU. The current pipeline records
   them at 60 fps.

   Bitrate is about 0.16 bit per pixel per frame (≈ 20 Mb/s at 1080p60), with a keyframe every
   second so seeking in the editor stays fast.
5. **Writing.** The fragmented MP4 is appended to `raw.mp4` as it grows. When recording stops, it
   is remuxed into a plain `video.mp4` with Mediabunny's `Conversion`, which copies the packets
   without re-encoding. Then the poster, duration and size are probed.

### Event log

While recording, the page preload logs:

- mouse moves, throttled to one per animation frame;
- button presses and releases, touches and wheel events;
- key presses, with keys in password and card fields replaced by `•`;
- changes of the CSS `cursor` under the pointer.

Events carry wall-clock times. They are aligned to the first frame using the time taken right
before `recorder.start()`. The `start` event fires about 100 ms late, after encoder set-up, so it
is not used. The last position and cursor kind seen before the start are kept at `t = 0`, so the
cursor is visible from the first frame.

The CSS cursor is found by briefly letting the page's own cursor show (`data-wr-peek` on
`<html>`). The preload reads `getComputedStyle(...).cursor` for the element under the pointer, and
works out `auto` (text, link or default) with `caretRangeFromPoint`. It samples again every 100 ms
and after each button press or release.

## The cursor while recording

Tab capture draws the system cursor into the video, and Chromium does not let you turn that off.
So while recording:

- the system cursor is hidden with user-origin CSS (`cursor: none !important`). This covers the
  page and also the app UI. Otherwise Chromium keeps the UI's arrow for a moment when the pointer
  re-enters the page, and the capture catches it.
- the cursor overlay window covers the window's content area. It ignores mouse events and cannot
  take focus. It polls the pointer position every 8 ms. It draws the cursor the page asked for over
  the page, or a touch mark on mobile presets, and an arrow elsewhere. The overlay is a separate
  window, so it is not part of the tab capture.

`src/main/cursors.ts` turns CSS cursor keywords into macOS cursor names. Examples:

- `pointer` → `pointinghand`;
- `grab` → `openhand`;
- `progress` → `busybutclickable`.

The images come from the PDFs in the HIServices framework, rasterized at 4× with `sips` and cached
in the app's data folder. Hotspot and animation frames are read from each cursor's `info.plist`.
The arrow, the I-beam and the touch mark are built-in SVGs, which are also the fallback on other
platforms.

## Editor

`src/renderer/src/editor/`

The editor came from an earlier photo and video gallery project and was adapted for screen
recordings.

- **Model** (`model.ts`, `types.ts`): tracks of clips over sources. A source is a take, an
  imported video, an audio file or an image. Clips have in/out points, speed, volume and framing
  (rotation, flip, crop). Transitions sit between clips, and a project-wide cursor setting
  controls the cursor. Undo/redo keeps snapshots of the project.
- **Preview** (`player.ts`, `Stage.tsx`): `<video>`, `<img>` and `<audio>` elements driven by a
  timeline clock. Transitions are applied as CSS "looks". The cursor is drawn on a canvas layer.
- **Cursor** (`cursor.ts`): builds a track from the event log, smoothed with a spring. It also
  keeps a timeline of cursor kinds and draws each cursor's image (animated cursors have several
  frames), or a touch mark on mobile, with a ripple on each click. Preview and export use the same
  drawing function.
- **Export** (`render.ts`, `exports.ts`): each video is decoded in order with Mediabunny. Each
  output frame is composed on a canvas: layers, transitions, framing, cursor. It is encoded to
  H.264 (MP4) or VP9 (WebM). Sound is mixed with an `OfflineAudioContext`.

### Saved projects

`src/main/projects.ts`, `src/renderer/src/editor/projects.ts`

**Save** (<kbd>⌘S</kbd>) writes the editor's `Project` as it is (tracks, clips, frame, cursor) to
`<recordings>/Projects/<id>.json`, with its name, duration and the media it uses (`<take id>` or
`import:<id>`, with their names). The media is referenced, not copied. The first save asks for a
name; later ones overwrite the file. Writes go to a temporary file that is then renamed.

The editor remembers the exact `Project` it last saved. It has unsaved changes when the current one
is another object, so undoing back to the saved state counts as saved. Closing with unsaved changes
offers to save.

Opening a project finds every source again from the takes and imports lists. If one is gone (a take
in the trash, a moved file), the editor says which and does not open. `restoreProject` fills in
settings added since the file was written and moves the id counter past the ids in the file, so new
clips never reuse one.

The library lists projects above the takes, with the poster of the take they are named after.

### Imported media

`src/main/imports.ts`, `src/renderer/src/editor/importing.ts`

Supported files:

- videos: MP4, MOV, WebM, MKV;
- audio: MP3, M4A, AAC, WAV, OGG, Opus, FLAC;
- images: PNG, JPEG, WebP, GIF, AVIF, BMP.

They come in through the media picker or by dropping them on the editor. Files are not copied.
`imports.json` in the app's data folder remembers each path, and the renderer reads them through
`media://import/<id>`.

The first time a file is used, Mediabunny probes its duration, size and tracks. A codec the app
cannot decode, such as ProRes, is refused with a clear message.

Where imported media goes on the timeline:

- videos and images go to a video layer, either appended or as a new layer at the playhead;
- an image starts at 5 s and can be stretched;
- audio goes to a new audio track at the playhead.

## Languages

The UI speaks English, Spanish and Brazilian Portuguese.

- **Strings**: `src/renderer/src/i18n/`. `pt-BR.ts` defines the keys. `en.ts` and `es.ts` are typed
  against it, so a missing key fails the type check. Components call `t('key', { params })`, and
  `tn()` for plurals. Numbers in messages are not grouped (`1920×1080`), but their decimals follow the
  language (`9:19,5` in Spanish and Portuguese).
- **Which language**: the record settings keep `language`, either `auto` or a language picked in the
  header. `auto` matches `navigator.languages`, and anything else falls back to English. `App`
  applies it before rendering, so switching re-renders the whole UI in place, editor included.
- **Preset names** are looked up by preset id (`preset.<id>`). The stored label is only a fallback,
  for custom sizes and old takes.
- **Main process**: `src/main/i18n.ts` holds the few strings the main process shows itself: the
  Recording and View menus, and the import dialog. The renderer reports its language over
  `app:locale`, and the menu is rebuilt. Until then, the main process uses the system's language.
  Chromium's own menus (File, Edit, Window) follow the system language.
- **Pinning it**: `RECFRAME_LOCALE=en|es|pt-BR` overrides the saved choice. The main process passes
  it to the UI as a command-line argument read by the preload. The smoke test pins `pt-BR`, and the
  screenshots script pins `en`.

To add a language, copy `en.ts` and translate it. Then register it in `LOCALES` and `matchLocale`
(`i18n/index.ts`), and add its menu strings in `src/main/i18n.ts`.

## Files on disk

| Where | What |
|---|---|
| `~/Movies/RecFrame/<take>/` | `video.mp4`, `events.json`, `poster.jpg`, `meta.json` |
| `~/Movies/RecFrame/Projects/` | Saved editing projects (`<id>.json`) |
| `<userData>/imports.json` | Imported media registry |
| `<userData>/cursors/` | Rasterized macOS cursors |
| `<userData>` Local Storage | Record and export settings |

`<userData>` is `~/Library/Application Support/RecFrame` on macOS.

The app was first called Web Recorder. On first launch, its data folder and recordings folder are
moved to the new names.

`media://take/...` and `media://import/...` are served by the main process (`serveMedia` in
`takes.ts`), with `Range` support so `<video>` can seek.

## Testing

`scripts/smoke.mjs` drives the built app with Playwright's Electron support. Environment
variables give it a temporary profile, recordings folder and start page:

- `RECFRAME_USER_DATA`;
- `RECFRAME_TAKES_DIR`;
- `RECFRAME_START_URL`;
- `RECFRAME_LOCALE`.

The test also checks that every button in a window drag region is marked `app-no-drag`.
Playwright's clicks bypass drag regions, but real clicks do not.
