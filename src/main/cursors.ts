import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { CursorAsset } from '../shared/types'

/**
 * Pictures of the pointer kinds a page can ask for (CSS `cursor`). On macOS they are the system's
 * own: vector PDFs with their hotspot in HIServices, rasterized at 4× with `sips` (once, cached in
 * the app's data folder). The arrow and the I-beam are built into AppKit, so they are drawn here.
 */

const run = promisify(execFile)
const SYSTEM = '/System/Library/Frameworks/ApplicationServices.framework/Versions/A/Frameworks/HIServices.framework/Versions/A/Resources/cursors'
const SCALE = 4

/** CSS keyword → system cursor. */
const SYSTEM_NAMES: Record<string, string> = {
  pointer: 'pointinghand',
  grab: 'openhand',
  '-webkit-grab': 'openhand',
  grabbing: 'closedhand',
  '-webkit-grabbing': 'closedhand',
  crosshair: 'cross',
  move: 'move',
  'all-scroll': 'move',
  'not-allowed': 'notallowed',
  'no-drop': 'notallowed',
  help: 'help',
  copy: 'copy',
  alias: 'makealias',
  'context-menu': 'contextualmenu',
  cell: 'cell',
  'zoom-in': 'zoomin',
  '-webkit-zoom-in': 'zoomin',
  'zoom-out': 'zoomout',
  '-webkit-zoom-out': 'zoomout',
  progress: 'busybutclickable',
  wait: 'busybutclickable',
  'vertical-text': 'ibeamhorizontal',
  'ew-resize': 'resizeeastwest',
  'col-resize': 'resizeleftright',
  'e-resize': 'resizeeast',
  'w-resize': 'resizewest',
  'ns-resize': 'resizenorthsouth',
  'row-resize': 'resizeupdown',
  'n-resize': 'resizenorth',
  's-resize': 'resizesouth',
  'nesw-resize': 'resizenortheastsouthwest',
  'ne-resize': 'resizenortheast',
  'sw-resize': 'resizesouthwest',
  'nwse-resize': 'resizenorthwestsoutheast',
  'nw-resize': 'resizenorthwest',
  'se-resize': 'resizesoutheast',
}

const svg = (body: string, w: number, h: number) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * SCALE}" height="${h * SCALE}" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString('base64')}`

/** AppKit's arrow and I-beam (not shipped as files), redrawn. */
const BUILT_IN: Record<string, CursorAsset> = {
  /** The live mark of a finger, for mobile recordings. */
  touch: {
    kind: 'touch',
    url: svg('<circle cx="14" cy="14" r="11" fill="rgba(255,255,255,0.35)" stroke="rgba(255,255,255,0.95)" stroke-width="2"/><circle cx="14" cy="14" r="12.5" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>', 28, 28),
    width: 28,
    height: 28,
    hotX: 14,
    hotY: 14,
    frames: 1,
    delay: 0,
  },
  default: {
    kind: 'default',
    url: svg('<path d="M3 2 L3 18.6 L7.3 14.6 L10.1 21.1 L12.9 19.9 L10.1 13.5 L15.6 13.5 Z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>', 18, 24),
    width: 18,
    height: 24,
    hotX: 3,
    hotY: 2,
    frames: 1,
    delay: 0,
  },
  text: {
    kind: 'text',
    url: svg(
      '<g fill="none" stroke-linecap="round"><path d="M3 2.5 Q6 2.5 6 5 L6 17 Q6 19.5 3 19.5 M9 2.5 Q6 2.5 6 5 M6 17 Q6 19.5 9 19.5 M4 11 L8 11" stroke="#fff" stroke-width="3.2"/><path d="M3 2.5 Q6 2.5 6 5 L6 17 Q6 19.5 3 19.5 M9 2.5 Q6 2.5 6 5 M6 17 Q6 19.5 9 19.5 M4 11 L8 11" stroke="#000" stroke-width="1.3"/></g>',
      12,
      22,
    ),
    width: 12,
    height: 22,
    hotX: 6,
    hotY: 11,
    frames: 1,
    delay: 0,
  },
}

const cache = new Map<string, Promise<CursorAsset | null>>()

/** The picture for a CSS cursor keyword (`none` → null; unknown → the arrow). */
export function cursorAsset(kind: string): Promise<CursorAsset | null> {
  if (kind === 'none') return Promise.resolve(null)
  const name = SYSTEM_NAMES[kind]
  if (!name || process.platform !== 'darwin') return Promise.resolve(BUILT_IN[kind] ?? { ...BUILT_IN.default!, kind })
  let p = cache.get(name)
  if (!p) {
    p = systemCursor(kind, name).catch((e: unknown) => {
      console.warn(`cursor ${name}:`, e)
      return { ...BUILT_IN.default!, kind }
    })
    cache.set(name, p)
  }
  return p
}

async function systemCursor(kind: string, name: string): Promise<CursorAsset> {
  const dir = join(SYSTEM, name)
  const { stdout } = await run('plutil', ['-convert', 'json', '-o', '-', join(dir, 'info.plist')])
  const info = JSON.parse(stdout) as { hotx?: number; hoty?: number; frames?: number; delay?: number }
  const cacheDir = join(app.getPath('userData'), 'cursors')
  await fs.mkdir(cacheDir, { recursive: true })
  const png = join(cacheDir, `${name}@${SCALE}x.png`)
  const size = async () => {
    const { stdout: out } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', join(dir, 'cursor.pdf')])
    const w = Number(/pixelWidth: ([\d.]+)/.exec(out)?.[1])
    const h = Number(/pixelHeight: ([\d.]+)/.exec(out)?.[1])
    if (!w || !h) throw new Error('unknown size')
    return { w, h }
  }
  const { w, h } = await size()
  try {
    await fs.access(png)
  } catch {
    await run('sips', ['-s', 'format', 'png', '--resampleHeightWidthMax', String(Math.round(Math.max(w, h) * SCALE)), join(dir, 'cursor.pdf'), '--out', png])
  }
  const frames = Math.max(1, Math.round(info.frames ?? 1))
  return {
    kind,
    url: `data:image/png;base64,${(await fs.readFile(png)).toString('base64')}`,
    width: w,
    height: h / frames,
    hotX: info.hotx ?? 0,
    hotY: info.hoty ?? 0,
    frames,
    delay: info.delay ?? 0,
  }
}

/** Rasterizes every system pointer ahead of time (the first recording shows them without delay). */
export function warmCursors() {
  if (process.platform !== 'darwin') return
  void cursorAssets(Object.keys(SYSTEM_NAMES))
}

export async function cursorAssets(kinds: string[]): Promise<Record<string, CursorAsset>> {
  const out: Record<string, CursorAsset> = {}
  await Promise.all(
    [...new Set(kinds)].map(async (k) => {
      const a = await cursorAsset(k)
      if (a) out[k] = a
    }),
  )
  return out
}
