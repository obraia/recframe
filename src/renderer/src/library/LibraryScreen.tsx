import { Clapperboard, FolderOpen, Pencil, Smartphone, Trash2, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ProjectSummary, Take } from '@shared/types'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui'
import { revealLabel, t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatBytes, formatDateShort, formatTime as formatClock } from '@/lib/format'
import { useProjectsVersion } from '@/stores/projects'
import { useRecording } from '@/stores/recording'
import { toast } from '@/stores/toast'
import { formatTime } from '@/editor/model'

interface Props {
  onEdit: (takes: Take[]) => void
  onOpenProject: (id: string) => void
  onRecord: () => void
}

export function useTakes(): { takes: Take[] | null; reload: () => void } {
  const version = useRecording((s) => s.takesVersion)
  const [takes, setTakes] = useState<Take[] | null>(null)
  useEffect(() => {
    let alive = true
    void window.recorder.takes.list().then((list) => alive && setTakes(list))
    return () => {
      alive = false
    }
  }, [version])
  return { takes, reload: () => useRecording.getState().takesChanged() }
}

export function useProjects(): { projects: ProjectSummary[] | null; reload: () => void } {
  const version = useProjectsVersion((s) => s.version)
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  useEffect(() => {
    let alive = true
    void window.recorder.projects.list().then((list) => alive && setProjects(list))
    return () => {
      alive = false
    }
  }, [version])
  return { projects, reload: () => useProjectsVersion.getState().changed() }
}

/** Saved editing projects and the recordings on disk: open a project, or one recording (or several, in order) in the editor. */
export function LibraryScreen({ onEdit, onOpenProject, onRecord }: Props) {
  const { takes, reload } = useTakes()
  const { projects } = useProjects()
  const [selected, setSelected] = useState<string[]>([])
  const [removing, setRemoving] = useState<Take | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  const picked = selected.map((id) => takes?.find((t) => t.id === id)).filter((t): t is Take => !!t)

  if (takes && !takes.length && projects && !projects.length)
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="max-w-sm">
          <Video className="mx-auto mb-3 size-10 text-muted" />
          <p className="font-medium">{t('library.empty')}</p>
          <p className="mt-1 text-sm text-muted">{t('library.emptyHint')}</p>
          <Button className="mt-5" variant="primary" onClick={onRecord}>
            {t('library.goToBrowser')}
          </Button>
        </div>
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-4">
        <p className="flex-1 text-sm text-muted">{picked.length ? tn('library.selected', picked.length) : t('library.hint', { mod: window.recorder.platform === 'darwin' ? '⌘' : 'Ctrl' })}</p>
        {picked.length > 0 && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              {t('library.clearSelection')}
            </Button>
            <Button size="sm" variant="primary" icon={Clapperboard} onClick={() => onEdit(picked)}>
              {t(picked.length > 1 ? 'library.editTogether' : 'library.edit')}
            </Button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!!projects?.length && (
          <>
            <ProjectsSection projects={projects} takes={takes ?? []} onOpen={onOpenProject} />
            {!!takes?.length && <h3 className="mb-3 mt-6 text-sm font-semibold text-muted">{t('library.recordings')}</h3>}
          </>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {takes?.map((take) => {
            const order = selected.indexOf(take.id)
            return (
              <article
                key={take.id}
                className={cn('group overflow-hidden rounded-xl border bg-surface transition', order >= 0 ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-white/25')}
              >
                <button
                  type="button"
                  onClick={(e) => (e.metaKey || e.ctrlKey || e.shiftKey || selected.length ? toggle(take.id) : onEdit([take]))}
                  className="relative block aspect-video w-full overflow-hidden bg-black"
                  title={t('library.openInEditor')}
                >
                  {take.posterUrl ? <img src={take.posterUrl} alt="" className="size-full object-contain" draggable={false} /> : <Video className="m-auto size-8 text-muted" />}
                  <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 text-[11px] font-medium tabular-nums">{formatTime(take.duration, 0)}</span>
                  {order >= 0 && <span className="absolute left-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-accent text-xs font-bold text-accent-fg">{order + 1}</span>}
                </button>
                <div className="p-3">
                  {renaming === take.id ? (
                    <input
                      autoFocus
                      defaultValue={take.name}
                      onBlur={(e) => {
                        setRenaming(null)
                        if (e.target.value.trim() && e.target.value !== take.name) void window.recorder.takes.rename(take.id, e.target.value).then(reload)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') setRenaming(null)
                      }}
                      className="w-full rounded border border-accent bg-bg px-1 text-sm outline-none"
                    />
                  ) : (
                    <p className="truncate text-sm font-medium" title={take.name}>
                      {take.name}
                    </p>
                  )}
                  <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
                    {take.preset.mobile && <Smartphone className="size-3" />}
                    {take.width}×{take.height} · {take.fps} fps · {formatBytes(take.size)}
                  </p>
                  <p className="truncate text-xs text-muted" title={take.url}>
                    {take.url}
                  </p>
                  <div className="mt-2 flex gap-1 opacity-70 transition group-hover:opacity-100">
                    <SmallButton label={t('library.rename')} icon={Pencil} onClick={() => setRenaming(take.id)} />
                    <SmallButton label={revealLabel()} icon={FolderOpen} onClick={() => window.recorder.takes.reveal(take.id)} />
                    <SmallButton label={t('library.trash')} icon={Trash2} onClick={() => setRemoving(take)} />
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </div>
      <ConfirmDialog
        open={!!removing}
        title={t('library.trashTitle')}
        body={removing ? t('library.trashBody', { name: removing.name }) : ''}
        confirmLabel={t('library.trash')}
        danger
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const take = removing
          setRemoving(null)
          if (!take) return
          setSelected((cur) => cur.filter((x) => x !== take.id))
          void window.recorder.takes
            .remove(take.id)
            .then(reload)
            .catch((e: unknown) => toast.error(t('library.removeFailed', { error: e instanceof Error ? e.message : String(e) })))
        }}
      />
    </div>
  )
}

function SmallButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Pencil; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="grid size-7 place-items-center rounded-md text-muted hover:bg-white/10 hover:text-fg">
      <Icon className="size-3.5" />
    </button>
  )
}

/** Saved editing projects, most recently changed first. */
function ProjectsSection({ projects, takes, onOpen }: { projects: ProjectSummary[]; takes: Take[]; onOpen: (id: string) => void }) {
  const { reload } = useProjects()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [removing, setRemoving] = useState<ProjectSummary | null>(null)
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-muted">{t('library.projects')}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {projects.map((p) => {
          const poster = takes.find((x) => x.id === p.media[0]?.id)?.posterUrl
          const updated = new Date(p.updatedAt).toISOString()
          return (
            <article key={p.id} className="group overflow-hidden rounded-xl border border-line bg-surface transition hover:border-white/25">
              <button type="button" onClick={() => onOpen(p.id)} className="relative block aspect-video w-full overflow-hidden bg-black" title={t('library.openProject')} aria-label={`${t('library.openProject')}: ${p.name}`}>
                {poster ? <img src={poster} alt="" className="size-full object-contain" draggable={false} /> : <Clapperboard className="m-auto size-8 text-muted" />}
                <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-black/75 px-1.5 text-[11px] font-medium">
                  <Clapperboard className="size-3" />
                  {t('library.project')}
                </span>
                <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 text-[11px] font-medium tabular-nums">{formatTime(p.duration, 0)}</span>
              </button>
              <div className="p-3">
                {renaming === p.id ? (
                  <input
                    autoFocus
                    defaultValue={p.name}
                    onBlur={(e) => {
                      setRenaming(null)
                      if (e.target.value.trim() && e.target.value !== p.name) void window.recorder.projects.rename(p.id, e.target.value).then(reload)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    className="w-full rounded border border-accent bg-bg px-1 text-sm outline-none"
                  />
                ) : (
                  <p className="truncate text-sm font-medium" title={p.name}>
                    {p.name}
                  </p>
                )}
                <p className="mt-0.5 truncate text-xs text-muted">{t('library.projectUpdated', { date: formatDateShort(updated), time: formatClock(updated) })}</p>
                <p className="truncate text-xs text-muted" title={p.media.map((m) => m.name).join(', ')}>
                  {tn('library.projectMedia', p.media.length)}
                </p>
                <div className="mt-2 flex gap-1 opacity-70 transition group-hover:opacity-100">
                  <SmallButton label={t('library.rename')} icon={Pencil} onClick={() => setRenaming(p.id)} />
                  <SmallButton label={t('library.trash')} icon={Trash2} onClick={() => setRemoving(p)} />
                </div>
              </div>
            </article>
          )
        })}
      </div>
      <ConfirmDialog
        open={!!removing}
        title={t('library.trashProjectTitle')}
        body={removing ? t('library.trashProjectBody', { name: removing.name }) : ''}
        confirmLabel={t('library.trash')}
        danger
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const project = removing
          setRemoving(null)
          if (!project) return
          void window.recorder.projects
            .remove(project.id)
            .then(reload)
            .catch((e: unknown) => toast.error(t('library.removeFailed', { error: e instanceof Error ? e.message : String(e) })))
        }}
      />
    </section>
  )
}
