import type { ProjectFile, Take } from '@shared/types'
import { t } from '@/i18n'
import { useProjectsVersion } from '@/stores/projects'
import { loadCursorPictures } from './cursor'
import { sourceOfImport } from './importing'
import { primaryMedia, restoreProject, sourceOf, totalDuration, usedSources, type Project, type Source, type Sources } from './model'
import { mediaOfTake } from './types'

/**
 * Saved editing projects: the timeline as the editor keeps it, plus which recordings and imported
 * files it uses. Opening one finds those again (they are referenced, not copied).
 */

/** A recording with its event log, ready for the timeline. */
export async function sourceOfTake(take: Take): Promise<Source> {
  const events = await window.recorder.takes.events(take.id)
  await loadCursorPictures([events])
  return sourceOf(mediaOfTake(take, events))
}

/** The project of a file and every source it uses; throws, naming them, when some are gone. */
export async function openProject(file: ProjectFile): Promise<{ project: Project; sources: Source[] }> {
  const project = restoreProject(file.timeline)
  const ids = usedSources(project)
  const [takes, imports] = await Promise.all([window.recorder.takes.list(), window.recorder.imports.list()])
  const nameOf = (id: string) => file.media.find((m) => m.id === id)?.name ?? id
  const missing: string[] = []
  const sources = await Promise.all(
    ids.map(async (id) => {
      if (id.startsWith('import:')) {
        const item = imports.find((m) => `import:${m.id}` === id)
        if (!item || item.missing) {
          missing.push(item ? `${item.name} (${item.path})` : nameOf(id))
          return null
        }
        return sourceOfImport(item)
      }
      const take = takes.find((x) => x.id === id)
      if (!take) {
        missing.push(nameOf(id))
        return null
      }
      return sourceOfTake(take)
    }),
  )
  if (missing.length) throw new Error(t('project.missingMedia', { list: missing.join(', ') }))
  return { project, sources: sources.filter((s): s is Source => !!s) }
}

/** Writes the project (a new file when `id` is null). */
export async function saveProject(project: Project, sources: Sources, id: string | null, name: string): Promise<ProjectFile> {
  const first = primaryMedia(project, sources)?.id
  const ids = usedSources(project).sort((a, b) => Number(b === first) - Number(a === first))
  const saved = await window.recorder.projects.save({
    version: 1,
    id,
    name,
    duration: totalDuration(project),
    media: ids.map((x) => ({ id: x, name: sources[x]?.media.name ?? x })),
    timeline: project,
  })
  useProjectsVersion.getState().changed()
  return saved
}
