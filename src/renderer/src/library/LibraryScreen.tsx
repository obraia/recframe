import { Clapperboard, FolderOpen, Pencil, Smartphone, Trash2, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Take } from '@shared/types'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatBytes } from '@/lib/format'
import { useRecording } from '@/stores/recording'
import { toast } from '@/stores/toast'
import { formatTime } from '@/editor/model'

interface Props {
  onEdit: (takes: Take[]) => void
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

/** The recordings on disk: open one (or several, in order) in the editor. */
export function LibraryScreen({ onEdit, onRecord }: Props) {
  const { takes, reload } = useTakes()
  const [selected, setSelected] = useState<string[]>([])
  const [removing, setRemoving] = useState<Take | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  const picked = selected.map((id) => takes?.find((t) => t.id === id)).filter((t): t is Take => !!t)

  if (takes && !takes.length)
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="max-w-sm">
          <Video className="mx-auto mb-3 size-10 text-muted" />
          <p className="font-medium">Nenhuma gravação ainda</p>
          <p className="mt-1 text-sm text-muted">Abra uma página no navegador, escolha o dispositivo e clique em Gravar.</p>
          <Button className="mt-5" variant="primary" onClick={onRecord}>
            Ir para o navegador
          </Button>
        </div>
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-4">
        <p className="flex-1 text-sm text-muted">{picked.length ? `${picked.length} selecionada(s) — abrem no editor nesta ordem` : 'Clique para editar · ⌘-clique para juntar várias'}</p>
        {picked.length > 0 && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              Limpar seleção
            </Button>
            <Button size="sm" variant="primary" icon={Clapperboard} onClick={() => onEdit(picked)}>
              Editar {picked.length > 1 ? 'juntas' : ''}
            </Button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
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
                  title="Abrir no editor"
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
                    <SmallButton label="Renomear" icon={Pencil} onClick={() => setRenaming(take.id)} />
                    <SmallButton label="Mostrar no Finder" icon={FolderOpen} onClick={() => window.recorder.takes.reveal(take.id)} />
                    <SmallButton label="Mover para a lixeira" icon={Trash2} onClick={() => setRemoving(take)} />
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </div>
      <ConfirmDialog
        open={!!removing}
        title="Mover a gravação para a lixeira?"
        body={removing ? `“${removing.name}” vai para a lixeira do sistema (dá para recuperar de lá).` : ''}
        confirmLabel="Mover para a lixeira"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const t = removing
          setRemoving(null)
          if (!t) return
          setSelected((cur) => cur.filter((x) => x !== t.id))
          void window.recorder.takes
            .remove(t.id)
            .then(reload)
            .catch((e: unknown) => toast.error(`Não foi possível remover: ${e instanceof Error ? e.message : e}`))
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
