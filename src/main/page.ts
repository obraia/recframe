import { join } from 'node:path'
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'
import type { BrowserState, InputEvent, Preset, Rect, ViewLayout } from '../shared/types'
import { CursorOverlay } from './cursorOverlay'

/**
 * Hides the system pointer over the page while recording (the capture would draw it). The page's
 * preload sets `data-wr-peek` for an instant to read the pointer the page asks for.
 */
const HIDE_POINTER = 'html:not([data-wr-peek]), html:not([data-wr-peek]) * { cursor: none !important; }'

/** Chromium is what renders the page, so mobile presets claim to be Chrome on Android. */
function mobileUserAgent(): string {
  const chrome = process.versions.chrome ?? '140.0.0.0'
  const major = chrome.split('.')[0]
  return `Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`
}

/**
 * The page being recorded: a `WebContentsView` laid over the app window, emulating the preset's
 * viewport through the DevTools protocol (layout size, `devicePixelRatio`, touch, user agent) and
 * scaled to fit the area the app gives it. Emulating, rather than zooming, keeps the page's own
 * `devicePixelRatio` right (WebGL canvases stay sharp) and lets the screen capture render it at
 * its full size whatever the window size.
 */
export class PageView {
  readonly view: WebContentsView
  private preset: Preset | null = null
  private area: Rect | null = null
  private layoutNow: ViewLayout | null = null
  private attached = false
  /** While recording the page keeps its size and scale, and the system pointer is hidden over it. */
  private locked = false
  private hiddenPointer: string | null = null
  /** The app's own pointer, hidden while recording too (see `CursorOverlay.show`). */
  private hiddenAppPointer: string | null = null
  /**
   * Mobile presets: turn mouse input into touch events. Off by default: Chromium then draws its own
   * touch pointer (a circle that ignores the page's CSS) and the capture records it.
   */
  private touchInput = false
  private readonly overlay: CursorOverlay

  constructor(
    private readonly win: BrowserWindow,
    private readonly onState: (s: BrowserState) => void,
    private readonly onInput: (e: InputEvent) => void,
  ) {
    this.view = new WebContentsView({
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/page.cjs'),
        // Its own storage, apart from the app's.
        partition: 'persist:browse',
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    })
    this.view.setBackgroundColor('#ffffff')
    win.contentView.addChildView(this.view)
    this.overlay = new CursorOverlay(win)
    // The overlay is a separate window: keep it over the page.
    win.on('move', () => this.placeOverlay())
    win.on('closed', () => this.overlay.destroy())
    this.view.setBounds({ x: 0, y: 0, width: 0, height: 0 })

    const wc = this.wc
    const emit = () => this.onState(this.state())
    wc.on('did-start-loading', emit)
    wc.on('did-stop-loading', emit)
    wc.on('did-navigate', emit)
    wc.on('did-navigate-in-page', emit)
    wc.on('page-title-updated', emit)
    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) console.warn(`load failed ${code} ${desc} ${url}`)
      emit()
    })
    // Links that open a new window stay in this one: there is only one page to record.
    wc.setWindowOpenHandler(({ url }) => {
      void wc.loadURL(url)
      return { action: 'deny' }
    })
    wc.ipc.on('page:input', (_e, ev: InputEvent) => {
      if (this.locked && ev.type === 'cursor' && !this.preset?.mobile) void this.overlay.setKind(ev.kind)
      if (this.locked && this.preset?.mobile && (ev.type === 'down' || ev.type === 'up')) this.overlay.setPressed(ev.type === 'down')
      this.onInput(ev)
    })
    // A page loaded while recording hides the pointer too.
    wc.on('dom-ready', () => {
      if (!this.locked) return
      void this.hidePointer(true)
      wc.send('page:recording', true)
    })
  }

  get wc(): WebContents {
    return this.view.webContents
  }

  state(): BrowserState {
    const wc = this.wc
    return {
      url: wc.getURL(),
      title: wc.getTitle(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading(),
    }
  }

  async navigate(input: string) {
    await this.wc.loadURL(normalizeUrl(input)).catch(() => {
      // Failed loads are reported through `did-fail-load`.
    })
  }

  setVisible(visible: boolean) {
    this.view.setVisible(visible)
  }

  setLocked(locked: boolean) {
    this.locked = locked
    void this.hidePointer(locked)
    this.wc.send('page:recording', locked)
    // On a phone there is no pointer: a touch mark instead.
    if (locked) void this.overlay.setKind(this.preset?.mobile ? 'touch' : 'default')
    if (locked) this.placeOverlay()
    else {
      this.overlay.hide()
      void this.refresh()
    }
  }

  private async hidePointer(hide: boolean) {
    const app = this.win.webContents
    if (this.hiddenAppPointer) {
      const key = this.hiddenAppPointer
      this.hiddenAppPointer = null
      await app.removeInsertedCSS(key).catch(() => undefined)
    }
    if (hide) this.hiddenAppPointer = await app.insertCSS('html, html * { cursor: none !important; }', { cssOrigin: 'user' }).catch(() => null)
    const wc = this.wc
    if (this.hiddenPointer) {
      const key = this.hiddenPointer
      this.hiddenPointer = null
      await wc.removeInsertedCSS(key).catch(() => undefined)
    }
    if (hide) this.hiddenPointer = await wc.insertCSS(HIDE_POINTER, { cssOrigin: 'user' }).catch(() => null)
  }

  /** The live pointer window over the page (only while recording). */
  private placeOverlay() {
    if (!this.locked || !this.layoutNow) return
    const content = this.win.getContentBounds()
    const b = this.layoutNow.bounds
    this.overlay.show(content, { x: content.x + b.x, y: content.y + b.y, width: b.width, height: b.height })
  }

  /**
   * Fits the page into `area` (window pixels) and emulates `preset`. The page is never shown bigger
   * than 100 %: the screen capture renders it at most at twice its emulated size, so its quality
   * follows how big it is on screen (`scale`).
   */
  async layout(area: Rect, preset: Preset): Promise<ViewLayout> {
    if (this.locked && this.layoutNow) {
      this.area = area
      return this.layoutNow
    }
    const changed = !this.preset || JSON.stringify(this.preset) !== JSON.stringify(preset)
    this.area = area
    this.preset = preset
    const scale = captureFriendlyScale(preset, Math.max(0.05, Math.min(1, area.width / preset.width, area.height / preset.height)))
    const width = Math.max(1, Math.round(preset.width * scale))
    const height = Math.max(1, Math.round(preset.height * scale))
    const bounds = {
      x: Math.round(area.x + (area.width - width) / 2),
      y: Math.round(area.y + (area.height - height) / 2),
      width,
      height,
    }
    this.view.setBounds(bounds)
    await this.emulate(width / preset.width, changed)
    this.layoutNow = { bounds, scale: width / preset.width }
    return this.layoutNow
  }

  async setTouchInput(on: boolean) {
    if (this.touchInput === on) return
    this.touchInput = on
    if (this.attached) await this.applyTouchInput()
  }

  private async applyTouchInput() {
    const on = !!this.preset?.mobile && this.touchInput
    await this.wc.debugger.sendCommand('Emulation.setEmitTouchEventsForMouse', { enabled: on, configuration: on ? 'mobile' : 'desktop' })
  }

  private async emulate(scale: number, presetChanged: boolean) {
    const p = this.preset
    if (!p) return
    const dbg = this.wc.debugger
    if (!this.attached) {
      dbg.attach('1.3')
      this.attached = true
      dbg.on('detach', () => (this.attached = false))
    }
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: p.width,
      height: p.height,
      deviceScaleFactor: p.dpr,
      mobile: p.mobile,
      scale,
      screenWidth: p.width,
      screenHeight: p.height,
      // The view keeps the bounds this class gives it: left to itself, the emulation resizes the native
      // view to the emulated size (when re-applied), covering the rest of the window.
      dontSetVisibleSize: true,
    })
    if (!presetChanged) return
    await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: p.mobile, maxTouchPoints: p.mobile ? 5 : 1 })
    await this.applyTouchInput()
    const ua = p.mobile ? mobileUserAgent() : this.wc.session.getUserAgent()
    await dbg.sendCommand('Emulation.setUserAgentOverride', { userAgent: ua, platform: p.mobile ? 'Android' : '' })
    // A new user agent or touch support only reaches scripts after a reload.
    if (this.wc.getURL() && !this.wc.getURL().startsWith('about:')) this.wc.reload()
  }

  /** Re-applies the layout (after the window moved to another screen, for instance). */
  async refresh() {
    if (this.area && this.preset) await this.layout(this.area, this.preset)
  }
}

/** Chromium renders a captured page at its on-screen size times one of these (HiDPI capture). */
const CAPTURE_STEPS = [1, 1.25, 1.5, 1.75, 2]

/**
 * The largest on-screen scale up to `fit` at which the capture yields exactly the video size: the
 * page shown at `density / step` (whole pixels) and captured at `step` gives `size · density`, with
 * no resampling. When the window is too small for that, `fit` (the video is then smaller).
 */
export function captureFriendlyScale(p: Preset, fit: number): number {
  const density = Math.min(p.dpr, 2)
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6
  for (const step of CAPTURE_STEPS) {
    const k = density / step
    if (k <= fit + 1e-9 && whole(p.width * k) && whole(p.height * k)) return k
  }
  // No step gives whole pixels: the nearest that fits, rounded.
  for (const step of CAPTURE_STEPS) if (density / step <= fit + 1e-9) return density / step
  return fit
}

/** `example.com` → `https://example.com`; `localhost:5173` → `http://localhost:5173`; words → a search. */
export function normalizeUrl(input: string): string {
  const s = input.trim()
  if (!s) return 'about:blank'
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(localhost|[\d.]+):\d+/i.test(s)) return s
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.local|[\w-]+\.localhost|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?(\/|$)/i.test(s)
  if (local) return `http://${s}`
  if (/^[^\s]+\.[^\s]{2,}/.test(s) && !s.includes(' ')) return `https://${s}`
  return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`
}
