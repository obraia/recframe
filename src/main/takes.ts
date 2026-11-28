import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { app, shell } from 'electron'
import type { InputEvent, Take, TakeMeta } from '../shared/types'
import { importPath } from './imports'

/**
 * Recordings ("takes"), one folder each under `~/Movies/RecFrame`: `video.mp4`, `events.json`
 * (what the user did, in seconds from the first frame), `poster.jpg` and `meta.json`. The app's
 * renderer reads them through the `media://` protocol.
 */

export const takesDir = () => process.env.RECFRAME_TAKES_DIR ?? join(app.getPath('videos'), 'RecFrame')

/** Recordings made while the app was called Web Recorder move to the new folder once. */
export async function moveLegacyTakes() {
  if (process.env.RECFRAME_TAKES_DIR) return
  const legacy = join(app.getPath('videos'), 'Web Recorder')
  if ((await exists(legacy)) && !(await exists(takesDir()))) await fs.rename(legacy, takesDir()).catch((e) => console.warn('could not move the recordings folder:', e))
}

const ID = /^[\w-]{1,64}$/

function takeDir(id: string): string {
  if (!ID.test(id)) throw new Error(`invalid take id: ${id}`)
  return join(takesDir(), id)
}

function newId(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`
}

const exists = (p: string) =>
  fs.access(p).then(
    () => true,
    () => false,
  )

async function toTake(id: string, meta: TakeMeta): Promise<Take> {
  const dir = takeDir(id)
  const [stat, hasPoster] = await Promise.all([fs.stat(join(dir, 'video.mp4')), exists(join(dir, 'poster.jpg'))])
  const v = stat.mtimeMs.toFixed(0)
  return {
    ...meta,
    id,
    videoUrl: `media://take/${id}/video.mp4`,
    posterUrl: hasPoster ? `media://take/${id}/poster.jpg?v=${v}` : null,
    eventsUrl: `media://take/${id}/events.json`,
    size: stat.size,
  }
}

/**
 * A new take folder. The recorder writes the capture to `raw.mp4` (fragmented, as `MediaRecorder`
 * makes it), then remuxes it into `video.mp4` and removes the raw file.
 */
export async function beginTake(): Promise<{ id: string; rawPath: string }> {
  const id = newId()
  const dir = takeDir(id)
  await fs.mkdir(dir, { recursive: true })
  return { id, rawPath: join(dir, 'raw.mp4') }
}

export function takeFilePath(id: string, name: 'video.mp4' | 'raw.mp4'): string {
  return join(takeDir(id), name)
}

export async function removeTakeFile(id: string, name: 'raw.mp4') {
  await fs.rm(join(takeDir(id), name), { force: true })
}

export async function finishTake(id: string, meta: Omit<TakeMeta, 'id'>, events: InputEvent[], poster: Uint8Array | null): Promise<Take> {
  const dir = takeDir(id)
  const full: TakeMeta = { ...meta, id }
  await fs.writeFile(join(dir, 'events.json'), JSON.stringify(events))
  if (poster) await fs.writeFile(join(dir, 'poster.jpg'), poster)
  await fs.writeFile(join(dir, 'meta.json'), JSON.stringify(full, null, 2))
  return toTake(id, full)
}

export async function discardTake(id: string) {
  await fs.rm(takeDir(id), { recursive: true, force: true })
}

export async function listTakes(): Promise<Take[]> {
  const root = takesDir()
  const names = await fs.readdir(root).catch(() => [] as string[])
  const takes = await Promise.all(
    names
      .filter((n) => ID.test(n))
      .map(async (id) => {
        try {
          const meta = JSON.parse(await fs.readFile(join(root, id, 'meta.json'), 'utf8')) as TakeMeta
          return await toTake(id, meta)
        } catch {
          // Unfinished or foreign folder.
          return null
        }
      }),
  )
  return takes.filter((t): t is Take => !!t).sort((a, b) => b.createdAt - a.createdAt)
}

export async function renameTake(id: string, name: string): Promise<Take> {
  const file = join(takeDir(id), 'meta.json')
  const meta = JSON.parse(await fs.readFile(file, 'utf8')) as TakeMeta
  meta.name = name.trim() || meta.name
  await fs.writeFile(file, JSON.stringify(meta, null, 2))
  return toTake(id, meta)
}

export async function removeTake(id: string) {
  await shell.trashItem(takeDir(id))
}

export function revealTake(id: string) {
  shell.showItemInFolder(join(takeDir(id), 'video.mp4'))
}

export async function takeEvents(id: string): Promise<InputEvent[]> {
  try {
    return JSON.parse(await fs.readFile(join(takeDir(id), 'events.json'), 'utf8')) as InputEvent[]
  } catch {
    return []
  }
}

// --- media:// ----------------------------------------------------------------------------------------

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  json: 'application/json',
}

/**
 * `media://take/<id>/<file>` (recordings) and `media://import/<id>` (imported files), with byte
 * ranges (video seeking).
 */
export async function serveMedia(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const parts = decodeURIComponent(url.pathname).replace(/^\/+/, '').split('/')
  let path: string
  if (url.host === 'import') {
    const found = parts[0] && /^[\w-]{1,64}$/.test(parts[0]) ? await importPath(parts[0]) : null
    if (!found) return new Response('not found', { status: 404 })
    path = found
  } else {
    const [id, file] = parts
    if (url.host !== 'take' || !id || !file || !ID.test(id) || !/^[\w.-]+$/.test(file)) return new Response('not found', { status: 404 })
    const dir = takeDir(id)
    path = resolve(dir, file)
    if (!path.startsWith(dir + sep)) return new Response('not found', { status: 404 })
  }
  let size: number
  try {
    size = (await fs.stat(path)).size
  } catch {
    return new Response('not found', { status: 404 })
  }
  const headers: Record<string, string> = {
    'Content-Type': TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Cache-Control': 'no-cache',
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    let end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    start = Math.max(0, start)
    end = Math.max(start, end)
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
    return new Response(body, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } })
  }
  if (req.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(size) } })
  const body = Readable.toWeb(createReadStream(path)) as ReadableStream
  return new Response(body, { headers: { ...headers, 'Content-Length': String(size) } })
}

// --- Files written by the renderer (recordings, exports) ----------------------------------------------

const open = new Map<number, { handle: fs.FileHandle; path: string }>()
let nextHandle = 1

export async function openForWrite(path: string): Promise<number> {
  const handle = await fs.open(path, 'w')
  const id = nextHandle++
  open.set(id, { handle, path })
  return id
}

export async function writeAt(id: number, position: number, data: Uint8Array) {
  const f = open.get(id)
  if (!f) throw new Error('file is not open')
  let done = 0
  while (done < data.byteLength) {
    const { bytesWritten } = await f.handle.write(data, done, data.byteLength - done, position + done)
    done += bytesWritten
  }
}

export async function closeFile(id: number): Promise<string | null> {
  const f = open.get(id)
  if (!f) return null
  open.delete(id)
  await f.handle.close()
  return f.path
}

export async function abortFile(id: number) {
  const path = await closeFile(id)
  if (path) await fs.rm(path, { force: true })
}
