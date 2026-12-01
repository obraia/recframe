import { create } from 'zustand'
import { t } from '@/i18n'
import { toast, useToasts } from '@/stores/toast'
import type { Project, Sources } from './model'
import { renderProject, type ExportProgress, type ExportSettings } from './render'

export interface ExportJob {
  id: number
  name: string
  path: string
  status: 'running' | 'done' | 'failed' | 'canceled'
  progress: number
  stage: ExportProgress['stage']
  error?: string
}

interface ExportsState {
  jobs: ExportJob[]
  cancel: (id: number) => void
  dismiss: (id: number) => void
  /** Drops every job that is no longer running. */
  clearFinished: () => void
}

const controllers = new Map<number, AbortController>()
let seq = 0

export const useExports = create<ExportsState>()((set) => ({
  jobs: [],
  cancel: (id) => controllers.get(id)?.abort(),
  dismiss: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
  clearFinished: () => set((s) => ({ jobs: s.jobs.filter((j) => j.status === 'running') })),
}))

function update(id: number, patch: Partial<ExportJob>) {
  useExports.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }))
}

/**
 * Asks where to save, then renders in the background (it goes on if the editor closes). Returns
 * false when the user cancelled the save dialog.
 */
export async function startExport(project: Project, sources: Sources, settings: ExportSettings, baseName: string): Promise<boolean> {
  const ext = settings.format
  const safe = baseName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'video'
  const { file, path } = await window.recorder.file.saveDialog(`${safe}.${ext}`, [{ name: t(ext === 'mp4' ? 'export.fileMp4' : 'export.fileWebm'), extensions: [ext] }])
  if (file === null || !path) return false
  const id = ++seq
  const name = path.split(/[\\/]/).pop() ?? path
  const controller = new AbortController()
  controllers.set(id, controller)
  useExports.setState((s) => ({ jobs: [...s.jobs, { id, name, path, status: 'running', progress: 0, stage: 'audio' }] }))
  void renderProject(project, sources, settings, file, (p) => update(id, { progress: p.progress, stage: p.stage }), controller.signal)
    .then(() => {
      update(id, { status: 'done', progress: 1 })
      useToasts.getState().show(t('export.done', { name }), { kind: 'success', durationMs: 8000, action: { label: t('export.show'), run: () => window.recorder.file.reveal(path) } })
    })
    .catch((e: unknown) => {
      if (controller.signal.aborted) {
        update(id, { status: 'canceled' })
        return
      }
      const msg = e instanceof Error ? e.message : String(e)
      update(id, { status: 'failed', error: msg })
      toast.error(t('export.failed', { name, error: msg }))
    })
    .finally(() => controllers.delete(id))
  return true
}
