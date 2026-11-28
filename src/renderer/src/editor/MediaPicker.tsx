import { AlertTriangle, Check, Film, FolderOpen, Image as ImageIcon, Music, Upload, Video, X } from 'lucide-react'
import { useCallback, useEffect, useState, type DragEvent } from 'react'
import type { ImportedMedia, Take } from '@shared/types'
import { Dialog } from '@/components/Dialog'
import { Button, Spinner } from '@/components/ui'
import { revealLabel, t } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatBytes } from '@/lib/format'
import { useTakes } from '@/library/LibraryScreen'
import { toast } from '@/stores/toast'
import { formatTime } from './model'

/** Something picked to add to the timeline. */
export type PickedMedia = { type: 'take'; take: Take } | { type: 'import'; item: ImportedMedia }

export type PickerTab = 'takes' | 'imports'

const pickedKey = (p: PickedMedia) => (p.type === 'take' ? `t:${p.take.id}` : `i:${p.item.id}`)

/** The imported files (refreshed on demand). */
export function useImports(): { imports: ImportedMedia[] | null; reload: () => Promise<void> } {
  const [imports, setImports] = useState<ImportedMedia[] | null>(null)
  const reload = useCallback(async () => setImports(await window.recorder.imports.list()), [])
  useEffect(() => {
    void reload()
  }, [reload])
  return { imports, reload }
}

/** Shows what was left out of an import (unsupported or not a file). */
export function reportSkipped(skipped: string[]) {
  if (skipped.length) toast.error(t('media.unsupported', { files: `${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''}` }))
}

/**
 * Picks what to add to the timeline, in the order clicked: recordings, or videos, sounds and
 * pictures imported from the computer (with the file picker or by dropping files here).
 */
export function MediaPicker({ open, initialTab = 'takes', onClose, onPick }: { open: boolean; initialTab?: PickerTab; onClose: () => void; onPick: (items: PickedMedia[]) => void }) {
  const { takes } = useTakes()
  const { imports, reload } = useImports()
  const [tab, setTab] = useState<PickerTab>(initialTab)
  const [picked, setPicked] = useState<PickedMedia[]>([])
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggle = (p: PickedMedia) =>
    setPicked((cur) => (cur.some((x) => pickedKey(x) === pickedKey(p)) ? cur.filter((x) => pickedKey(x) !== pickedKey(p)) : [...cur, p]))
  const orderOf = (p: PickedMedia) => picked.findIndex((x) => pickedKey(x) === pickedKey(p))

  /** New imports land picked, on the Importados tab. */
  const imported = async (r: { added: ImportedMedia[]; skipped: string[] }) => {
    reportSkipped(r.skipped)
    if (!r.added.length) return
    await reload()
    setTab('imports')
    setPicked((cur) => [...cur, ...r.added.filter((m) => !cur.some((x) => x.type === 'import' && x.item.id === m.id)).map((item) => ({ type: 'import' as const, item }))])
  }

  const pickFiles = async () => {
    setBusy(true)
    try {
      await imported(await window.recorder.imports.pick())
    } finally {
      setBusy(false)
    }
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const files = [...e.dataTransfer.files]
    if (files.length) await imported(await window.recorder.imports.addFiles(files))
  }

  return (
    <Dialog
      open={open}
      wide
      onClose={onClose}
      title={t('videoEditor.add')}
      footer={
        <>
          <Button variant="ghost" icon={Upload} loading={busy} onClick={() => void pickFiles()} className="mr-auto">
            {t('media.importFiles')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!picked.length} onClick={() => onPick(picked)}>
            {picked.length ? t('media.addN', { n: picked.length }) : t('media.add')}
          </Button>
        </>
      }
    >
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(e) => void onDrop(e)}
        className={cn('relative -mx-1 rounded-xl px-1', dragging && 'ring-2 ring-accent')}
      >
        <div role="tablist" className="mb-3 flex gap-1 rounded-lg bg-bg p-1">
          {(
            [
              ['takes', t('media.tabTakes'), takes?.length],
              ['imports', t('media.tabImports'), imports?.length],
            ] as const
          ).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn('h-8 flex-1 rounded-md text-sm transition', tab === id ? 'bg-surface-2 font-medium text-fg' : 'text-muted hover:text-fg')}
            >
              {label}
              {n ? <span className="ml-1 text-muted">{n}</span> : null}
            </button>
          ))}
        </div>

        {tab === 'takes' ? (
          !takes ? (
            <Loading />
          ) : !takes.length ? (
            <Empty icon={Video} text={t('media.noTakes')} />
          ) : (
            <Grid>
              {takes.map((take) => {
                const p: PickedMedia = { type: 'take', take }
                return (
                  <Card key={take.id} order={orderOf(p)} many={picked.length > 1} onClick={() => toggle(p)} title={take.name} subtitle={`${take.width}×${take.height}`} badge={formatTime(take.duration, 0)}>
                    {take.posterUrl ? <img src={take.posterUrl} alt="" className="size-full object-contain" /> : <Video className="m-auto size-6 text-muted" />}
                  </Card>
                )
              })}
            </Grid>
          )
        ) : !imports ? (
          <Loading />
        ) : !imports.length ? (
          <Empty icon={Upload} text={t('media.noImports')} />
        ) : (
          <Grid>
            {imports.map((item) => {
              const p: PickedMedia = { type: 'import', item }
              return (
                <ImportCard
                  key={item.id}
                  item={item}
                  order={orderOf(p)}
                  many={picked.length > 1}
                  onClick={() => (item.missing ? toast.error(t('media.missing', { name: item.name, path: item.path })) : toggle(p))}
                  onForget={() =>
                    void window.recorder.imports.forget(item.id).then(() => {
                      setPicked((cur) => cur.filter((x) => !(x.type === 'import' && x.item.id === item.id)))
                      return reload()
                    })
                  }
                />
              )
            })}
          </Grid>
        )}
        {dragging && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl bg-black/60 text-sm font-medium">
            {t('media.dropToImport')}
          </div>
        )}
      </div>
    </Dialog>
  )
}

function ImportCard({ item, order, many, onClick, onForget }: { item: ImportedMedia; order: number; many: boolean; onClick: () => void; onForget: () => void }) {
  const Icon = item.kind === 'audio' ? Music : item.kind === 'image' ? ImageIcon : Film
  const meta = item.meta
  const badge = item.kind === 'image' ? t('media.image') : meta ? formatTime(meta.duration, 0) : undefined
  const subtitle = [meta && meta.width ? `${meta.width}×${meta.height}` : null, formatBytes(item.size)].filter(Boolean).join(' · ')
  return (
    <Card order={order} many={many} onClick={onClick} title={item.name} subtitle={subtitle} badge={badge} dim={item.missing}>
      {item.missing ? (
        <AlertTriangle className="m-auto size-6 text-warning" />
      ) : item.kind === 'image' ? (
        <img src={item.url} alt="" className="size-full object-contain" loading="lazy" />
      ) : item.kind === 'video' ? (
        <video src={`${item.url}#t=0.5`} muted preload="metadata" className="size-full object-contain" />
      ) : (
        <Icon className="m-auto size-7 text-muted" />
      )}
      <span className="absolute right-1 top-1 flex gap-1 opacity-0 transition group-hover:opacity-100">
        <IconChip label={revealLabel()} onClick={() => window.recorder.imports.reveal(item.path)} icon={FolderOpen} />
        <IconChip label={t('media.forget')} onClick={onForget} icon={X} />
      </span>
    </Card>
  )
}

function IconChip({ label, icon: Icon, onClick }: { label: string; icon: typeof X; onClick: () => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.stopPropagation()
          onClick()
        }
      }}
      className="grid size-6 place-items-center rounded-md bg-black/75 text-white hover:bg-black"
    >
      <Icon className="size-3.5" />
    </span>
  )
}

function Card({
  order,
  many,
  onClick,
  title,
  subtitle,
  badge,
  dim,
  children,
}: {
  order: number
  many: boolean
  onClick: () => void
  title: string
  subtitle?: string
  badge?: string
  dim?: boolean
  children: React.ReactNode
}) {
  return (
    <button type="button" onClick={onClick} className={cn('group overflow-hidden rounded-lg border text-left transition', order >= 0 ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-white/25', dim && 'opacity-50')}>
      <span className="relative flex aspect-video bg-black">
        {children}
        {badge && <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[10px] tabular-nums">{badge}</span>}
        {order >= 0 && (
          <span className="absolute left-1 top-1 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-fg">{many ? order + 1 : <Check className="size-3" />}</span>
        )}
      </span>
      <span className="block truncate px-2 pt-1 text-xs">{title}</span>
      {subtitle && <span className="block truncate px-2 pb-1.5 text-[10px] text-muted">{subtitle}</span>}
    </button>
  )
}

const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid max-h-[52vh] grid-cols-3 gap-2 overflow-y-auto py-1 pr-1">{children}</div>
const Loading = () => (
  <div className="grid h-40 place-items-center">
    <Spinner />
  </div>
)
const Empty = ({ icon: Icon, text }: { icon: typeof X; text: string }) => (
  <div className="grid h-40 place-items-center px-6 text-center text-sm text-muted">
    <div>
      <Icon className="mx-auto mb-2 size-7" />
      {text}
    </div>
  </div>
)
