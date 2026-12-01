import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import type { ImportedMedia, MediaKind, MediaMeta } from '../shared/types'
import { tm } from './i18n'

/**
 * Videos, sounds and pictures from elsewhere on the computer, for the editor. They are not copied:
 * the list (`imports.json` in the app's data folder) remembers where each file is, and the renderer
 * reads them through `media://import/<id>`. Their duration and size are probed by the renderer
 * (Mediabunny) and stored here.
 */

export const EXTENSIONS: Record<MediaKind, string[]> = {
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'],
  audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'],
}

function kindOf(path: string): MediaKind | null {
  const ext = extname(path).slice(1).toLowerCase()
  for (const [kind, list] of Object.entries(EXTENSIONS) as [MediaKind, string[]][]) if (list.includes(ext)) return kind
  return null
}

const file = () => join(app.getPath('userData'), 'imports.json')
let cache: ImportedMedia[] | null = null

async function load(): Promise<ImportedMedia[]> {
  if (!cache) {
    try {
      cache = JSON.parse(await fs.readFile(file(), 'utf8')) as ImportedMedia[]
    } catch {
      cache = []
    }
  }
  return cache
}

let writing: Promise<void> = Promise.resolve()

/**
 * Writes run one at a time (probes of several files save at once, and overlapping writes of one
 * file leave it corrupt), each to a temporary file first.
 */
async function save(list: ImportedMedia[]) {
  cache = list
  const write = async () => {
    const tmp = `${file()}.tmp`
    await fs.writeFile(tmp, JSON.stringify(cache, null, 2))
    await fs.rename(tmp, file())
  }
  writing = writing.then(write, write)
  await writing
}

const urlOf = (id: string) => `media://import/${id}`

/** The list, newest first, with files that went missing flagged. */
export async function listImports(): Promise<ImportedMedia[]> {
  const list = await load()
  return Promise.all(
    list.map(async (m) => ({
      ...m,
      url: urlOf(m.id),
      missing: await fs.access(m.path).then(
        () => false,
        () => true,
      ),
    })),
  )
}

/** Adds files (unsupported ones are left out; a file already in the list is not added twice). */
export async function addImports(paths: string[]): Promise<{ added: ImportedMedia[]; skipped: string[] }> {
  const list = await load()
  const added: ImportedMedia[] = []
  const fresh: ImportedMedia[] = []
  const skipped: string[] = []
  for (const path of paths) {
    const kind = kindOf(path)
    const stat = await fs.stat(path).catch(() => null)
    if (!kind || !stat?.isFile()) {
      skipped.push(basename(path))
      continue
    }
    const known = list.find((m) => m.path === path)
    if (known) {
      added.push({ ...known, url: urlOf(known.id), missing: false })
      continue
    }
    const m: ImportedMedia = {
      id: randomUUID(),
      name: basename(path),
      path,
      kind,
      size: stat.size,
      addedAt: Date.now(),
      meta: null,
      url: '',
      missing: false,
    }
    fresh.push(m)
    added.push({ ...m, url: urlOf(m.id) })
  }
  // Newest first, each batch in the order it came in.
  await save([...fresh, ...list])
  return { added, skipped }
}

export async function pickImports(win: BrowserWindow | null): Promise<{ added: ImportedMedia[]; skipped: string[] }> {
  const all = Object.values(EXTENSIONS).flat()
  const opts = {
    title: tm('import.title'),
    properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[],
    filters: [
      { name: tm('import.all'), extensions: all },
      { name: tm('import.videos'), extensions: EXTENSIONS.video },
      { name: tm('import.audio'), extensions: EXTENSIONS.audio },
      { name: tm('import.images'), extensions: EXTENSIONS.image },
    ],
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (r.canceled || !r.filePaths.length) return { added: [], skipped: [] }
  return addImports(r.filePaths)
}

export async function setImportMeta(id: string, meta: MediaMeta) {
  const list = await load()
  const m = list.find((x) => x.id === id)
  if (!m) return
  m.meta = meta
  await save(list)
}

/** Takes a file off the list (the file itself stays where it is). */
export async function forgetImport(id: string) {
  await save((await load()).filter((m) => m.id !== id))
}

/** Path of an imported file, for `media://import/<id>`. */
export async function importPath(id: string): Promise<string | null> {
  return (await load()).find((m) => m.id === id)?.path ?? null
}
