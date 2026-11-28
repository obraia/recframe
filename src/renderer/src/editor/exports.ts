import { create } from 'zustand'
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
}

const controllers = new Map<number, AbortController>()
let seq = 0

export const useExports = create<ExportsState>()((set) => ({
  jobs: [],
  cancel: (id) => controllers.get(id)?.abort(),
  dismiss: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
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
  const { file, path } = await window.recorder.file.saveDialog(`${safe}.${ext}`, [{ name: ext === 'mp4' ? 'Vídeo MP4' : 'Vídeo WebM', extensions: [ext] }])
  if (file === null || !path) return false
  const id = ++seq
  const name = path.split(/[\\/]/).pop() ?? path
  const controller = new AbortController()
  controllers.set(id, controller)
  useExports.setState((s) => ({ jobs: [...s.jobs, { id, name, path, status: 'running', progress: 0, stage: 'audio' }] }))
  void renderProject(project, sources, settings, file, (p) => update(id, { progress: p.progress, stage: p.stage }), controller.signal)
    .then(() => {
      update(id, { status: 'done', progress: 1 })
      useToasts.getState().show(`“${name}” exportado.`, { kind: 'success', durationMs: 8000, action: { label: 'Mostrar', run: () => window.recorder.file.reveal(path) } })
    })
    .catch((e: unknown) => {
      if (controller.signal.aborted) {
        update(id, { status: 'canceled' })
        return
      }
      const msg = e instanceof Error ? e.message : String(e)
      update(id, { status: 'failed', error: msg })
      toast.error(`A exportação de “${name}” falhou: ${msg}`)
    })
    .finally(() => controllers.delete(id))
  return true
}
