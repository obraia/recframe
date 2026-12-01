import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { shell } from 'electron'
import type { ProjectFile, ProjectSummary } from '../shared/types'
import { takesDir } from './takes'

/**
 * Editing projects saved to continue later: one JSON file each in `<recordings>/Projects/`, next to
 * the recordings they use. A project only references its media (recordings by take id, imported
 * files by import id); the videos are never copied.
 */

const ID = /^[\w-]{1,64}$/

const projectsDir = () => join(takesDir(), 'Projects')

function projectFile(id: string): string {
  if (!ID.test(id)) throw new Error(`invalid project id: ${id}`)
  return join(projectsDir(), `${id}.json`)
}

const summaryOf = ({ id, name, createdAt, updatedAt, duration, media }: ProjectFile): ProjectSummary => ({ id, name, createdAt, updatedAt, duration, media })

async function read(id: string): Promise<ProjectFile> {
  const p = JSON.parse(await fs.readFile(projectFile(id), 'utf8')) as ProjectFile
  if (p.version !== 1 || !p.timeline) throw new Error(`unsupported project file: ${id}`)
  return { ...p, id }
}

/** Written to a temporary file first, so a crash never leaves half a project. */
async function write(p: ProjectFile) {
  await fs.mkdir(projectsDir(), { recursive: true })
  const file = projectFile(p.id)
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, JSON.stringify(p))
  await fs.rename(tmp, file)
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const names = await fs.readdir(projectsDir()).catch(() => [] as string[])
  const list = await Promise.all(
    names
      .filter((n) => n.endsWith('.json') && ID.test(n.slice(0, -5)))
      .map((n) => read(n.slice(0, -5)).then(summaryOf, () => null)),
  )
  return list.filter((p): p is ProjectSummary => !!p).sort((a, b) => b.updatedAt - a.updatedAt)
}

export const getProject = (id: string) => read(id)

export async function saveProject(p: Omit<ProjectFile, 'id' | 'createdAt' | 'updatedAt'> & { id: string | null }): Promise<ProjectFile> {
  const now = Date.now()
  const old = p.id ? await read(p.id).catch(() => null) : null
  const saved: ProjectFile = {
    version: 1,
    id: old?.id ?? p.id ?? randomUUID(),
    name: p.name.trim() || old?.name || 'Project',
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
    duration: p.duration,
    media: p.media,
    timeline: p.timeline,
  }
  await write(saved)
  return saved
}

export async function renameProject(id: string, name: string): Promise<ProjectSummary> {
  const p = await read(id)
  const saved = { ...p, name: name.trim() || p.name }
  await write(saved)
  return summaryOf(saved)
}

export async function removeProject(id: string) {
  await shell.trashItem(projectFile(id))
}
