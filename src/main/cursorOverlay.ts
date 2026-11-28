import { join } from 'node:path'
import { BrowserWindow, screen, type Rectangle } from 'electron'
import type { CursorAsset } from '../shared/types'
import { cursorAsset } from './cursors'

/**
 * Chromium's tab capture draws the system pointer into the video, and that cannot be turned off.
 * While recording, the page hides the pointer (`cursor: none`) so the video stays clean (the editor
 * draws its own cursor from the event log), and this transparent window over the page, outside the
 * capture, shows the user the pointer the page asks for (the system's own pictures: hand, grab,
 * I-beam…) where the real one is. It never takes clicks nor focus; the position is read from the
 * system (no mouse events reach a click-through window).
 */
const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;background:transparent}
#p{position:fixed;left:0;top:0;display:none;pointer-events:none;background-repeat:no-repeat;filter:drop-shadow(0 1px 1px rgba(0,0,0,.45))}
@keyframes strip{to{background-position-y:var(--end)}}
body.down #p{filter:brightness(.55) drop-shadow(0 1px 1px rgba(0,0,0,.45));scale:.9}
</style></head><body><div id="p"></div></body></html>`

/** How often the pointer position is read (ms). */
const POLL_MS = 8

export class CursorOverlay {
  private win: BrowserWindow | null = null
  /** The window's content (where the overlay is) and the page in it, screen coordinates. */
  private rect: Rectangle | null = null
  private page: Rectangle | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private last = ''
  /** The page's pointer (from `setKind`); the app around it shows the arrow. */
  private asset: CursorAsset | null = null
  private arrow: CursorAsset | null = null
  /** What the overlay shows now (sent again once the window has loaded). */
  private shown: CursorAsset | null = null
  private onPage = true
  /** Only the latest `setKind` counts (pictures load at different speeds). */
  private seq = 0

  constructor(private readonly parent: BrowserWindow) {}

  /**
   * Shows the overlay over the whole window content `rect`, with the page at `page` (screen
   * coordinates): the app's own pointer is hidden while recording too (coming back to the page, the
   * capture would otherwise catch the arrow for an instant), so the overlay draws the arrow there.
   */
  show(rect: Rectangle, page: Rectangle) {
    this.rect = rect
    this.page = page
    void cursorAsset('default').then((a) => (this.arrow = a))
    if (!this.win || this.win.isDestroyed()) {
      this.win = new BrowserWindow({
        parent: this.parent,
        ...rect,
        transparent: true,
        backgroundColor: '#00000000',
        frame: false,
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        focusable: false,
        skipTaskbar: true,
        show: false,
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/overlay.cjs'),
          sandbox: true,
          contextIsolation: true,
        },
      })
      // Clicks and moves go through to the page.
      this.win.setIgnoreMouseEvents(true)
      this.win.webContents.on('did-finish-load', () => {
        this.win?.webContents.send('overlay:kind', this.shown)
        this.last = ''
      })
      void this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`)
    }
    this.win.setBounds(rect)
    this.win.showInactive()
    this.last = ''
    this.timer ??= setInterval(() => this.track(), POLL_MS)
  }

  private track() {
    const win = this.win
    const r = this.rect
    if (!win || win.isDestroyed() || !r) return
    const p = screen.getCursorScreenPoint()
    const x = p.x - r.x
    const y = p.y - r.y
    const inside = x >= 0 && y >= 0 && x < r.width && y < r.height
    const pg = this.page
    const onPage = !!pg && p.x >= pg.x && p.y >= pg.y && p.x < pg.x + pg.width && p.y < pg.y + pg.height
    if (onPage !== this.onPage) {
      this.onPage = onPage
      this.present()
    }
    const key = inside ? `${x},${y}` : 'out'
    if (key === this.last) return
    this.last = key
    win.webContents.send('overlay:pointer', inside ? x : -1, inside ? y : -1)
  }

  /** The page's pointer over the page, the arrow elsewhere. */
  private present() {
    const next = this.onPage ? this.asset : this.arrow
    if (next === this.shown) return
    this.shown = next
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isLoading()) this.win.webContents.send('overlay:kind', next)
  }

  /** Shows the picture of a CSS pointer kind (`none`: nothing). */
  async setKind(kind: string) {
    const seq = ++this.seq
    const asset = await cursorAsset(kind)
    if (seq !== this.seq) return
    this.asset = asset
    this.present()
  }

  /** Pressed look of the touch mark. */
  setPressed(down: boolean) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('overlay:pressed', down)
  }

  hide() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (this.win && !this.win.isDestroyed()) this.win.hide()
  }

  destroy() {
    this.hide()
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}
