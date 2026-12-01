/** Types shared by the main process, the preloads and the app's renderer. */

/** How the recorded page is laid out and rendered. */
export interface Preset {
  id: string
  label: string
  /** Layout viewport, CSS pixels. */
  width: number
  height: number
  /** `devicePixelRatio` the page sees. */
  dpr: number
  /** Mobile layout (meta viewport), touch events and a mobile user agent. */
  mobile: boolean
}

/** Area of the app window, in window pixels (DIP). */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface BrowserState {
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
}

/** Where the page view ended up inside the area the app gave it, and at what scale. */
export interface ViewLayout {
  bounds: Rect
  /** On-screen pixels per page CSS pixel. */
  scale: number
}

/**
 * Something the user did on the recorded page. `t` is the wall clock (Unix ms, sub-millisecond) while
 * recording; in a saved take it is seconds from the take's first frame. `x`/`y` are 0..1 of the
 * layout viewport.
 */
export type InputEvent =
  | { t: number; type: 'move'; x: number; y: number }
  | { t: number; type: 'down' | 'up'; x: number; y: number; button: number; touch: boolean }
  | { t: number; type: 'wheel'; x: number; y: number; dx: number; dy: number }
  | { t: number; type: 'key'; key: string; code: string; mods: string[]; masked: boolean }
  /** The pointer the page asks for changed (CSS keyword: `default`, `pointer`, `grab`, `text`…). */
  | { t: number; type: 'cursor'; kind: string }

/** A recording, as saved next to its video (`meta.json`). */
export interface TakeMeta {
  id: string
  name: string
  /** Unix ms. */
  createdAt: number
  url: string
  title: string
  preset: Preset
  /** Video pixels. */
  width: number
  height: number
  fps: number
  /** Seconds. */
  duration: number
  hasAudio: boolean
}

export interface Take extends TakeMeta {
  /** `media://take/<id>/video.mp4` */
  videoUrl: string
  posterUrl: string | null
  eventsUrl: string
  /** Bytes. */
  size: number
}

/** Picture of a pointer kind (the system's own on macOS), as a data URL. */
export interface CursorAsset {
  kind: string
  url: string
  /** Size of one frame, in points (≈ CSS pixels). */
  width: number
  height: number
  /** Point of the picture that sits on the pointer position, in points. */
  hotX: number
  hotY: number
  /** Animated pointers: frames stacked vertically, shown `delay` seconds each. */
  frames: number
  delay: number
}

export type MediaKind = 'video' | 'audio' | 'image'

/** What a probe of an imported file found (null until probed). */
export interface MediaMeta {
  /** Seconds (0 for pictures). */
  duration: number
  width: number
  height: number
  hasVideo: boolean
  hasAudio: boolean
}

/** A video, sound or picture from elsewhere on the computer, referenced (not copied). */
export interface ImportedMedia {
  id: string
  name: string
  path: string
  kind: MediaKind
  /** Bytes. */
  size: number
  addedAt: number
  meta: MediaMeta | null
  /** `media://import/<id>` */
  url: string
  /** The file is no longer where it was. */
  missing: boolean
}

/**
 * An editing project saved to continue later (`<recordings>/Projects/<id>.json`). It references the
 * recordings and imported files it uses (by media id), it never copies them.
 */
export interface ProjectSummary {
  id: string
  name: string
  /** Unix ms. */
  createdAt: number
  updatedAt: number
  /** Seconds of the edited timeline. */
  duration: number
  /**
   * Media the timeline uses: `id` is a take id or `import:<id>`. The first one is the video the
   * project is named after (its poster in the library). `name` is kept to say what is missing.
   */
  media: { id: string; name: string }[]
}

export interface ProjectFile extends ProjectSummary {
  version: 1
  /** The editor's timeline (tracks, clips, frame, cursor), as the editor wrote it. */
  timeline: unknown
}

export interface RecordingTarget {
  id: string
  /** Handle to write the video with `file.write`. */
  file: number
}

export interface SaveDialogResult {
  /** Handle to write with `file.write`, or null when the user cancelled. */
  file: number | null
  path: string | null
}

/** What the app's renderer can ask of the main process (`window.recorder`). */
export type UiLocale = 'en' | 'es' | 'pt-BR'

export interface RecorderApi {
  platform: string
  /** Language pinned from outside (`RECFRAME_LOCALE`, for tests and screenshots), else null. */
  forcedLocale: UiLocale | null
  /** Tells the main process the UI language (menus, dialogs). */
  setLocale(locale: UiLocale): void
  browser: {
    navigate(url: string): Promise<void>
    back(): void
    forward(): void
    reload(): void
    stop(): void
    devtools(): void
    /** Puts the page in `area` with `preset`; returns where it landed. */
    layout(area: Rect, preset: Preset): Promise<ViewLayout>
    setVisible(visible: boolean): void
    focus(): void
    /** Keeps the page's size and scale while recording. */
    lock(locked: boolean): void
    /** Mobile presets: turn mouse input into touch events (Chromium then draws a touch pointer the capture records). */
    setTouchInput(on: boolean): void
    onState(cb: (s: BrowserState) => void): () => void
    onInput(cb: (e: InputEvent) => void): () => void
  }
  takes: {
    /** A new take folder (`file`: its raw.mp4); the next screen capture request records the page. */
    begin(): Promise<RecordingTarget>
    /** Opens the take's final video.mp4 for writing (the remuxed recording). */
    openVideo(id: string): Promise<number>
    removeRaw(id: string): Promise<void>
    finish(id: string, meta: Omit<TakeMeta, 'id'>, events: InputEvent[], poster: Uint8Array | null): Promise<Take>
    discard(id: string): Promise<void>
    list(): Promise<Take[]>
    rename(id: string, name: string): Promise<Take>
    /** Moves the take to the trash. */
    remove(id: string): Promise<void>
    reveal(id: string): void
    events(id: string): Promise<InputEvent[]>
  }
  file: {
    write(file: number, position: number, data: Uint8Array): Promise<void>
    close(file: number): Promise<void>
    /** Closes and deletes a file that was being written. */
    abort(file: number): Promise<void>
    saveDialog(defaultName: string, filters: { name: string; extensions: string[] }[]): Promise<SaveDialogResult>
    reveal(path: string): void
  }
  imports: {
    list(): Promise<ImportedMedia[]>
    /** Opens the system file picker. */
    pick(): Promise<{ added: ImportedMedia[]; skipped: string[] }>
    /** Files dropped on the window (`File` objects of a drop). */
    addFiles(files: File[]): Promise<{ added: ImportedMedia[]; skipped: string[] }>
    setMeta(id: string, meta: MediaMeta): Promise<void>
    /** Takes a file off the list (the file stays where it is). */
    forget(id: string): Promise<void>
    reveal(path: string): void
  }
  projects: {
    /** Newest change first. */
    list(): Promise<ProjectSummary[]>
    get(id: string): Promise<ProjectFile>
    /** Writes the project (a new one when `id` is empty); returns it as saved. */
    save(project: Omit<ProjectFile, 'id' | 'createdAt' | 'updatedAt'> & { id: string | null }): Promise<ProjectFile>
    rename(id: string, name: string): Promise<ProjectSummary>
    /** Moves the project file to the trash (the videos it uses stay). */
    remove(id: string): Promise<void>
  }
  cursors: {
    /** Pictures for these pointer kinds (unknown kinds get the arrow). */
    get(kinds: string[]): Promise<Record<string, CursorAsset>>
  }
  /** Menu shortcuts (start/stop recording…), wherever the focus is. */
  onCommand(cb: (command: AppCommand) => void): () => void
}

export type AppCommand = 'toggle-recording' | 'focus-url'
