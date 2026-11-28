import { AlertTriangle, Loader2, Pause, Play, Redo2, Undo2, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { Take } from '@shared/types'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { HeaderButton } from '@/photo/controls'
import { useHistory } from '@/photo/useHistory'
import { toast } from '@/stores/toast'
import { loadCursorPictures } from './cursor'
import { ExportDialog } from './ExportDialog'
import { ExportsIndicator } from './ExportsIndicator'
import { ImportError, sourceOfImport } from './importing'
import { MediaPicker, reportSkipped, type PickedMedia, type PickerTab } from './MediaPicker'
import {
  addLayer,
  allClips,
  appendSources,
  baseTrack,
  canvasOf,
  clipAt,
  clipEnd,
  findClip,
  initialProject,
  isPristine,
  moveClip,
  MAX_TRACKS,
  pictureAt,
  primaryMedia,
  removeClip,
  removeTrack,
  setTrackMuted,
  sourceOf,
  splitAt,
  totalDuration,
  trimClip,
  turned,
  type Project,
  type Size,
  type Source,
  type Sources,
} from './model'
import { TimelinePlayer, usePlaying } from './player'
import { Stage } from './Stage'
import { Timeline } from './Timeline'
import { TOOLS, type ToolContext, type ToolId } from './tools'
import { CAPS, mediaOfTake } from './types'

interface Props {
  /** Recordings to edit, in timeline order (several = joined). */
  takes: Take[]
  onClose: () => void
}

const isMac = window.recorder.platform === 'darwin'

/** A recording with its event log, ready for the timeline. */
async function loadSource(take: Take): Promise<Source> {
  const events = await window.recorder.takes.events(take.id)
  await loadCursorPictures([events])
  return sourceOf(mediaOfTake(take, events))
}

/** Full-window video editor: trim/split/join recordings, speed, transitions, crop, cursor, audio, export. */
export function VideoEditor({ takes: takesProp, onClose }: Props) {
  const [sources, setSources] = useState<Source[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The list is read once: the editor owns the timeline from then on.
  const [takes] = useState(takesProp)

  useEffect(() => {
    let alive = true
    Promise.all(takes.map(loadSource))
      .then((list) => alive && setSources(list))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [takes])

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('videoEditor.title')} className="fixed inset-0 z-[70] flex select-none flex-col bg-black text-white animate-[sg-viewer-in_160ms_ease-out]">
      {sources ? (
        <EditorBody initial={sources} onClose={onClose} />
      ) : (
        <>
          <div className={cn('app-drag flex h-12 items-center gap-1 px-1', isMac && 'pl-[84px]')}>
            <HeaderButton label={t('common.close')} icon={X} onClick={onClose} className="app-no-drag" />
            <h2 className="flex-1 truncate px-1 text-[15px] font-semibold">{t('videoEditor.title')}</h2>
          </div>
          <div className="grid flex-1 place-items-center p-6 text-center">
            {error ? (
              <div className="max-w-sm">
                <AlertTriangle className="mx-auto mb-3 size-8 text-warning" />
                <p className="font-medium">{t('videoEditor.loadError')}</p>
                <p className="mt-1 text-sm text-white/60">{error}</p>
                <Button className="mt-5" onClick={onClose}>
                  {t('common.close')}
                </Button>
              </div>
            ) : (
              <Loader2 className="size-8 animate-spin text-white/60" aria-label={t('common.loading')} />
            )}
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}

function EditorBody({ initial, onClose }: { initial: Source[]; onClose: () => void }) {
  const [sources, setSources] = useState<Sources>(() => Object.fromEntries(initial.map((s) => [s.media.id, s])))
  const history = useHistory<Project>(() => initialProject(initial))
  const { state: project, set, undo, redo, seal } = history
  const [player] = useState(() => new TimelinePlayer(project))
  useEffect(() => () => player.dispose(), [player])
  useLayoutEffect(() => player.setProject(project), [player, project])
  const playing = usePlaying(player)
  const [previewMuted, setPreviewMuted] = useState(false)
  const caps = CAPS

  const [toolId, setToolId] = useState<ToolId>('trim')
  const tool = TOOLS.find((x) => x.id === toolId) ?? TOOLS[0]!
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Without a picked clip, the tools act on the picture under the playhead.
  const atId = useSyncExternalStore(player.subscribe, () => {
    const base = baseTrack(project)
    return (pictureAt(project, player.time)?.clip ?? (base && clipAt(base, player.time)) ?? null)?.id ?? ''
  })
  const clip = findClip(project, selectedId ?? '')?.clip ?? findClip(project, atId)?.clip ?? null

  const [exporting, setExporting] = useState(false)
  /** Picking recordings to append at the end, or to put on a new layer at the playhead. */
  const [picking, setPicking] = useState<{ mode: 'append' | 'layer'; tab: PickerTab } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => rootRef.current?.focus(), [])

  const dirty = !isPristine(project, sources)
  const frameSize: Size = turned(canvasOf(project, sources), project.frame.rot)

  // --- Edits ---------------------------------------------------------------------------------------
  const split = useCallback(() => {
    const next = clip ? splitAt(project, clip.id, player.time) : null
    if (!next) {
      toast.info(t('videoEditor.splitTooClose'))
      return
    }
    set(next)
    setSelectedId(null)
  }, [project, player, set, clip])

  const deleteSelected = () => {
    if (!clip) return
    set((p) => removeClip(p, clip.id))
    setSelectedId(null)
  }

  const onTrim = (id: string, edge: 'start' | 'end', value: number) => {
    const next = trimClip(project, sources, id, edge, value)
    set(next, `trim:${id}:${edge}`)
    player.setProject(next)
    const c = findClip(next, id)?.clip
    if (c) player.seek(edge === 'start' ? c.at : clipEnd(c) - 0.02)
  }

  const onMove = (id: string, at: number, trackId: string) => {
    const next = moveClip(project, id, at, trackId)
    set(next, `move:${id}`)
    player.setProject(next)
    // Show the clip's first frame while it moves.
    const c = findClip(next, id)?.clip
    if (c) player.seek(c.at)
  }

  const onMetadata = (id: string, duration: number, size: Size) =>
    setSources((cur) => {
      const s = cur[id]
      if (!s || (s.duration > 0 && s.size.w > 0 && s.size.h > 0)) return cur
      return { ...cur, [id]: { ...s, duration: s.duration > 0 ? s.duration : duration, size: s.size.w > 0 && s.size.h > 0 ? s.size : size } }
    })

  /**
   * Adds recordings and imported files, in order, as one undo step: pictures (videos, images) at the
   * end of the base layer (`append`) or on a new layer at the playhead (`layer`); sounds alone on a
   * new audio track at the playhead.
   */
  const addMedia = async (list: PickedMedia[], mode: 'append' | 'layer') => {
    setPicking(null)
    // Each source adds up to a picture and a sound clip.
    const room = Math.floor((caps.max_clips - allClips(project).length) / 2)
    if (room <= 0) {
      toast.info(t('videoEditor.tooManyClips', { max: caps.max_clips }))
      return
    }
    const results = await Promise.allSettled(list.slice(0, room).map((p) => (p.type === 'take' ? loadSource(p.take) : sourceOfImport(p.item))))
    const added = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    for (const r of results)
      if (r.status === 'rejected') toast.error(r.reason instanceof ImportError ? r.reason.message : `Não foi possível adicionar: ${r.reason instanceof Error ? r.reason.message : r.reason}`)
    if (!added.length) return
    setSources((cur) => ({ ...cur, ...Object.fromEntries(added.map((s) => [s.media.id, s])) }))
    const pictures = added.filter((s) => s.media.hasVideo)
    const sounds = added.filter((s) => !s.media.hasVideo)
    let next = project
    if (pictures.length) next = mode === 'layer' ? addLayer(next, pictures, player.time) : appendSources(next, pictures)
    if (sounds.length) next = addLayer(next, sounds, player.time)
    if (next === project) {
      toast.info(t('videoEditor.tooManyTracks', { max: MAX_TRACKS }))
      return
    }
    set(next)
  }

  /** Files dropped on the editor: imported, then added like from the picker. */
  const onDropFiles = async (files: File[]) => {
    const r = await window.recorder.imports.addFiles(files)
    reportSkipped(r.skipped)
    if (r.added.length) await addMedia(r.added.map((item) => ({ type: 'import' as const, item })), 'append')
  }

  /** A cut picked on the timeline: its transition in the transitions tool. */
  const openCut = (id: string, at: number) => {
    setSelectedId(id)
    setToolId('transition')
    player.pause()
    player.seek(at)
  }

  const requestClose = useCallback(() => {
    if (dirty) setConfirmDiscard(true)
    else onClose()
  }, [dirty, onClose])

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (exporting || picking || confirmDiscard) return
    if ((e.target as HTMLElement).closest('input, textarea, select')) return
    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (e.key === 'Escape') {
      e.preventDefault()
      requestClose()
    } else if (mod && key === 'z') {
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    } else if (mod && key === 'y') {
      e.preventDefault()
      redo()
    } else if (e.key === ' ' || key === 'k') {
      if ((e.target as HTMLElement).closest('button')) return
      e.preventDefault()
      player.toggle()
    } else if (key === 's' && !mod) {
      e.preventDefault()
      split()
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) {
      e.preventDefault()
      deleteSelected()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      player.step(e.key === 'ArrowLeft' ? (e.shiftKey ? -30 : -1) : e.shiftKey ? 30 : 1)
    }
  }

  const ctx: ToolContext = {
    wide: true,
    project,
    sources,
    caps,
    player,
    clip,
    frameSize,
    set,
    seal,
    split,
    openPicker: (mode, tab = 'takes') => setPicking({ mode, tab }),
    openExport: () => {
      player.pause()
      setExporting(true)
    },
  }

  const Panel = tool.Panel
  const firstMedia = primaryMedia(project, sources)

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        if (picking || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        if (picking) return
        e.preventDefault()
        setDropping(false)
        void onDropFiles([...e.dataTransfer.files])
      }}
      className="flex min-h-0 flex-1 flex-col outline-none"
    >
      <header className={cn('app-drag flex h-12 shrink-0 items-center gap-0.5 border-b border-white/10 px-3', isMac && 'pl-[84px]')}>
        <HeaderButton label={t('editor.cancel')} icon={X} onClick={requestClose} className="app-no-drag" />
        <h2 className="min-w-0 flex-1 truncate px-1 text-[15px] font-semibold">
          {t('videoEditor.title')}
          {firstMedia && <span className="ml-2 text-sm font-normal text-white/50">{firstMedia.name}</span>}
        </h2>
        <ExportsIndicator className="app-no-drag mr-2" />
        <HeaderButton label={t('editor.undo')} icon={Undo2} onClick={undo} disabled={!history.canUndo} className="app-no-drag" />
        <HeaderButton label={t('editor.redo')} icon={Redo2} onClick={redo} disabled={!history.canRedo} className="app-no-drag" />
        <Button variant="primary" size="sm" className="app-no-drag ml-2" onClick={ctx.openExport} disabled={totalDuration(project) <= 0}>
          {t('videoEditor.export')}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Stage
            project={project}
            sources={sources}
            player={player}
            cropping={!!tool.cropping}
            onCrop={(crop, tag) => set((p) => ({ ...p, frame: { ...p.frame, crop } }), tag)}
            onCropEnd={seal}
            onMetadata={onMetadata}
          />
          <div className="shrink-0 border-t border-white/10 pt-1">
            <Timeline
              project={project}
              sources={sources}
              player={player}
              selectedId={clip?.id ?? null}
              movableId={findClip(project, selectedId ?? '') ? selectedId : null}
              onSelect={(id) => setSelectedId((cur) => (cur === id ? null : id))}
              onTrim={onTrim}
              onMove={onMove}
              onEditEnd={seal}
              onTrackMuted={(id, muted) => set((p) => setTrackMuted(p, id, muted))}
              onTrackRemove={(id) => {
                set((p) => removeTrack(p, id))
                setSelectedId(null)
              }}
              cuts={!!tool.cuts}
              onCut={openCut}
              toolbar={
                <>
                  <button
                    type="button"
                    onClick={() => player.toggle()}
                    aria-label={playing ? t('video.pause') : t('video.play')}
                    title={playing ? t('video.pause') : t('video.play')}
                    className="grid size-9 place-items-center rounded-full text-white hover:bg-white/10"
                  >
                    {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      player.setUserMuted(!previewMuted)
                      setPreviewMuted(!previewMuted)
                    }}
                    aria-label={previewMuted ? t('video.unmute') : t('video.mute')}
                    title={previewMuted ? t('video.unmute') : t('video.mute')}
                    className="grid size-9 place-items-center rounded-full text-white hover:bg-white/10"
                  >
                    {previewMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
                  </button>
                </>
              }
            />
          </div>
        </div>
        <aside className="flex w-80 shrink-0 flex-col border-l border-white/10">
          <div role="tablist" aria-label={t('videoEditor.tools')} className="grid shrink-0 grid-cols-3 gap-1 p-2">
            {TOOLS.map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={toolId === id}
                onClick={() => setToolId(id)}
                className={cn(
                  'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition',
                  toolId === id ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/10',
                )}
              >
                <Icon className="size-5" />
                {t(label)}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <Panel ctx={ctx} />
          </div>
        </aside>
      </div>

      {exporting && <ExportDialog open onClose={() => setExporting(false)} project={project} sources={sources} name={firstMedia?.name ?? 'video'} />}
      {picking && <MediaPicker open initialTab={picking.tab} onClose={() => setPicking(null)} onPick={(list) => void addMedia(list, picking.mode)} />}
      {dropping && (
        <div className="pointer-events-none fixed inset-0 z-[75] grid place-items-center bg-black/60 text-lg font-medium">
          Solte para adicionar vídeos, áudios ou imagens
        </div>
      )}
      <ConfirmDialog
        open={confirmDiscard}
        title={t('videoEditor.discardTitle')}
        body={t('videoEditor.discardBody')}
        confirmLabel={t('editor.discard')}
        danger
        onClose={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </div>
  )
}
