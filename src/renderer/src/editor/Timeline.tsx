import { AudioLines, Blend, Eye, EyeOff, Film, Link2, Plus, Volume2, VolumeX, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { useFilmstrip } from './filmstrip'
import { baseTrack, blendInto, blendsOf, clipBefore, clipEnd, clipLength, formatTime, speedLabel, totalDuration, videoTracks, type Clip, type Project, type Sources, type Track } from './model'
import { usePlayerTime, type Range, type TimelinePlayer } from './player'

/** Frames in each video's filmstrip (one request per video, cached by the browser and server). */
const STRIP_FRAMES = 24
/** Row heights: the audio row fits its controls with the same 8 px around them as on the sides. */
const ROW_H = { video: 52, audio: 44 } as const
const ROW_GAP = 4
const HANDLE_W = 16
const MAX_ZOOM = 40

interface Props {
  project: Project
  sources: Sources
  player: TimelinePlayer
  /** Clip the tools act on (highlighted, with trim handles). */
  selectedId: string | null
  /** Clip the user picked (clicked): only it can be dragged along; elsewhere a drag pans. */
  movableId: string | null
  onSelect: (id: string) => void
  /** Live trim of a clip edge to source time `value`. */
  onTrim: (id: string, edge: 'start' | 'end', value: number) => void
  /** Live move of a clip to output time `at` (on `trackId`, another track of the same kind). */
  onMove: (id: string, at: number, trackId: string) => void
  /** A trim or move drag ended (one undo step). */
  onEditEnd: () => void
  onTrackMuted: (trackId: string, muted: boolean) => void
  onTrackRemove: (trackId: string) => void
  /** Selection of part of the timeline (GIF tool). */
  range?: Range | null
  rangeLimits?: { min: number; max: number }
  onRange?: (r: Range) => void
  /** A button at every cut between clips of a video layer (transitions tool). */
  cuts?: boolean
  /** A cut was clicked: `id` is the clip after it, starting at `at`. */
  onCut?: (id: string, at: number) => void
  /** Buttons shown before the time (play/pause…). */
  toolbar?: ReactNode
}

type Drag =
  | { kind: 'trim'; id: string; edge: 'start' | 'end'; x0: number; v0: number; speed: number }
  /** `started` once the pointer moved far enough (until then it may be a tap). */
  | { kind: 'move'; id: string; x0: number; at0: number; trackId: string; trackKind: Track['kind']; started: boolean }
  | { kind: 'range'; part: 'start' | 'end' | 'move'; x0: number; r0: Range }
  /** Mouse drag on the track: pans the timeline (seeks); a click without moving jumps there. */
  | { kind: 'pan'; x0: number; scroll0: number; moved: boolean; onClip: boolean }

/**
 * Multi-track timeline: one row per video layer (top layer first) and per audio track, with a fixed
 * playhead in the middle: scrolling the clips under it seeks (like phone editors), playing scrolls
 * them. The selected clip shows handles to trim it; the picked one can be dragged along its row or to
 * another row of the same kind. With a mouse, dragging elsewhere pans and a click jumps there.
 */
export function Timeline(p: Props) {
  const { project, player } = p
  const scrollRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  /** Scale at the start of a drag: kept while dragging so what is dragged follows the pointer. */
  const [frozen, setFrozen] = useState<{ pps: number; total: number } | null>(null)
  /** A drag just ended: the click that follows must not toggle the selection. */
  const dragged = useRef(false)
  /** scrollLeft we set ourselves (to tell our scrolls from the user's). */
  const expected = useRef(-1)

  const total = Math.max(0.01, totalDuration(project))
  // The "fit" scale follows the longest the timeline has been: cutting keeps every clip's size on
  // screen, adding videos still fits them in.
  const [fitTotal, setFitTotal] = useState(total)
  if (total > fitTotal + 1e-6) setFitTotal(total)
  const fitPps = width > 0 ? (width * 0.8) / Math.max(total, fitTotal) : 40
  const maxPps = Math.max(fitPps, Math.min(400, 40_000 / total))
  const pps = Math.min(maxPps, Math.max(1, fitPps * zoom))
  const half = width / 2
  const viewPps = frozen?.pps ?? pps
  const viewTotal = frozen ? Math.max(frozen.total, total) : total
  const base = baseTrack(project)
  const canRemove = (tr: Track) => tr.kind === 'audio' || videoTracks(project).length > 1
  const rowsHeight = project.tracks.reduce((h, tr) => h + ROW_H[tr.kind] + ROW_GAP, 0)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Playing (or any seek) scrolls the clips under the playhead.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const sync = () => {
      if (drag.current && drag.current.kind !== 'range') return
      const x = player.time * pps
      if (Math.abs(el.scrollLeft - x) > 0.5) {
        expected.current = x
        el.scrollLeft = x
      }
    }
    sync()
    return player.subscribe(sync)
  }, [player, pps, width])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el || (drag.current && drag.current.kind !== 'pan')) return
    if (Math.abs(el.scrollLeft - expected.current) < 1.5) return
    expected.current = -1
    if (player.playing) player.pause()
    player.seek(el.scrollLeft / pps)
  }

  // Ctrl/⌘ + wheel and pinch zoom around the playhead.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, z * Math.exp(-e.deltaY / 200))))
    }
    let pinch: { d: number; z: number } | null = null
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e), z: zoomRef.current }
    }
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      setZoom(Math.min(MAX_ZOOM, Math.max(1, (pinch.z * dist(e)) / pinch.d)))
    }
    const onTouchEnd = () => {
      pinch = null
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  /** The row of `kind` under the pointer, if any. */
  const rowAt = (clientY: number, kind: Track['kind']): string | null => {
    for (const row of rowsRef.current?.querySelectorAll<HTMLElement>('[data-track]') ?? []) {
      const r = row.getBoundingClientRect()
      if (clientY >= r.top - ROW_GAP / 2 && clientY < r.bottom + ROW_GAP / 2) return row.dataset.kind === kind ? (row.dataset.track ?? null) : null
    }
    return null
  }

  // --- Dragging --------------------------------------------------------------------------------------
  const begin = (e: ReactPointerEvent, d: Drag) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      /* pointer already gone */
    }
    drag.current = d
    if (d.kind === 'move') return // starts once the pointer moves (a tap only selects)
    player.pause()
    setDragging(true)
    if (d.kind === 'trim') setFrozen({ pps, total })
  }
  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const dt = (e.clientX - d.x0) / viewPps
    if (d.kind === 'pan') {
      const el = scrollRef.current
      if (!el) return
      if (!d.moved) {
        if (Math.abs(e.clientX - d.x0) < 4) return
        d.moved = true
        // Captured only once it is a drag, so a plain click still reaches the clip under it.
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* pointer already gone */
        }
      }
      // Grab and pull: dragging to the left moves forward in time.
      el.scrollLeft = d.scroll0 - (e.clientX - d.x0)
    } else if (d.kind === 'move') {
      const row = rowAt(e.clientY, d.trackKind)
      if (!d.started) {
        if (Math.abs(e.clientX - d.x0) < 5 && (!row || row === d.trackId)) return
        d.started = true
        player.pause()
        setDragging(true)
        setFrozen({ pps, total })
      }
      if (row) d.trackId = row
      p.onMove(d.id, d.at0 + dt, d.trackId)
    } else if (d.kind === 'trim') {
      p.onTrim(d.id, d.edge, d.v0 + dt * d.speed)
    } else if (p.onRange && p.rangeLimits) {
      const { min, max } = p.rangeLimits
      const r = d.r0
      let next: Range
      if (d.part === 'move') {
        const len = r.end - r.start
        const start = Math.min(Math.max(0, r.start + dt), total - len)
        next = { start, end: start + len }
      } else if (d.part === 'start') {
        const start = Math.min(Math.max(0, r.start + dt, r.end - max), r.end - min)
        next = { start, end: r.end }
      } else {
        const end = Math.max(Math.min(total, r.end + dt, r.start + max), r.start + min)
        next = { start: r.start, end }
      }
      p.onRange(next)
    }
  }
  const end = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    if (d.kind === 'pan') {
      // After a drag the click lands on the (capturing) track, not on a clip.
      if (!d.moved && !d.onClip) {
        // Click on the ruler, empty space or a gap: jump there.
        const el = scrollRef.current
        if (el) {
          const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft - half
          player.pause()
          player.seek(x / viewPps)
        }
      }
      return
    }
    if (d.kind === 'move' && !d.started) return
    dragged.current = d.kind === 'move'
    setDragging(false)
    setFrozen(null)
    if (d.kind !== 'range') p.onEditEnd()
  }

  return (
    <div className="relative select-none">
      <div className="flex items-center justify-between gap-2 px-2 pb-1 text-xs tabular-nums text-white/70">
        <div className="flex min-w-0 items-center gap-1">
          {p.toolbar}
          <TimeLabel player={player} total={total} />
        </div>
        <div className="flex items-center">
          <button type="button" className="grid size-9 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30" aria-label={t('videoEditor.zoomOut')} title={t('videoEditor.zoomOut')} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 1.6))}>
            <ZoomOut className="size-4" />
          </button>
          <button type="button" className="grid size-9 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30" aria-label={t('videoEditor.zoomIn')} title={t('videoEditor.zoomIn')} disabled={pps >= maxPps} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.6))}>
            <ZoomIn className="size-4" />
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onPointerDown={(e) => {
          // Touch scrolls natively; a mouse grabs the track.
          if (e.pointerType !== 'mouse' || e.button !== 0 || drag.current) return
          const el = scrollRef.current
          if (!el) return
          e.preventDefault()
          const onClip = !!(e.target as HTMLElement).closest('[data-clip], [data-track-header]')
          drag.current = { kind: 'pan', x0: e.clientX, scroll0: el.scrollLeft, moved: false, onClip }
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className="relative max-h-[40vh] cursor-grab overflow-x-auto overflow-y-auto pb-3 pt-5 [scrollbar-width:none] active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
        role="group"
        tabIndex={0}
        aria-label={t('videoEditor.timeline')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            e.stopPropagation()
            const step = e.shiftKey ? 1 : 1 / 30
            player.pause()
            player.seek(player.time + (e.key === 'ArrowLeft' ? -step : step))
          }
        }}
      >
        <div ref={rowsRef} className="relative" style={{ width: viewTotal * viewPps + width, height: rowsHeight }}>
          <Ruler half={half} pps={viewPps} total={viewTotal} />
          {project.tracks.map((tr) => (
            <div key={tr.id} data-track={tr.id} data-kind={tr.kind} className="relative" style={{ height: ROW_H[tr.kind], marginBottom: ROW_GAP }}>
              {tr === base && <BaseGaps track={tr} half={half} pps={viewPps} total={viewTotal} height={ROW_H.video} />}
              {tr.clips.map((c) => (
                <ClipBlock
                  key={c.id}
                  clip={c}
                  track={tr}
                  sources={p.sources}
                  left={half + c.at * viewPps}
                  width={clipLength(c) * viewPps}
                  selected={c.id === p.selectedId}
                  movable={c.id === p.movableId}
                  trimming={dragging}
                  onSelect={() => {
                    if (dragged.current) {
                      dragged.current = false
                      return
                    }
                    p.onSelect(c.id)
                  }}
                  onHandle={(edge, e) => begin(e, { kind: 'trim', id: c.id, edge, x0: e.clientX, v0: edge === 'start' ? c.start : c.end, speed: c.speed })}
                  onBodyDown={(e) => begin(e, { kind: 'move', id: c.id, x0: e.clientX, at0: c.at, trackId: tr.id, trackKind: tr.kind, started: false })}
                />
              ))}
              {blendsOf(tr).map((b) => (
                <div
                  key={`blend:${b.to.id}`}
                  className="pointer-events-none absolute top-0 z-[11] rounded-md bg-linear-to-r from-white/0 via-white/45 to-white/0"
                  style={{ left: half + b.start * viewPps, width: (b.end - b.start) * viewPps, height: ROW_H[tr.kind] }}
                />
              ))}
              {tr.kind === 'video' &&
                tr.clips.map((c) => {
                  const has = !!blendInto(tr, c)
                  if (!clipBefore(tr, c) || (!has && !p.cuts)) return null
                  const at = formatTime(c.at)
                  const label = has ? t('videoEditor.transitionMarker', { at }) : t('videoEditor.addTransitionMarker', { at })
                  return (
                    <button
                      key={`cut:${c.id}`}
                      type="button"
                      data-clip
                      aria-label={label}
                      title={label}
                      onClick={(e) => {
                        e.stopPropagation()
                        p.onCut?.(c.id, c.at)
                      }}
                      className={cn(
                        'absolute top-1/2 z-[15] grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md shadow transition',
                        p.cuts ? 'size-6' : 'size-5',
                        has ? 'bg-white text-black' : 'bg-black/75 text-white ring-1 ring-white/60 hover:bg-black',
                        p.cuts && p.selectedId === c.id && 'ring-2 ring-accent',
                      )}
                      style={{ left: half + c.at * viewPps }}
                    >
                      {has ? <Blend className="size-3.5" /> : <Plus className="size-3.5" />}
                    </button>
                  )
                })}
              <TrackHeader track={tr} removable={canRemove(tr)} onMuted={(m) => p.onTrackMuted(tr.id, m)} onRemove={() => p.onTrackRemove(tr.id)} />
            </div>
          ))}
          {p.range && (
            <RangeBox
              left={half + p.range.start * pps}
              width={(p.range.end - p.range.start) * pps}
              length={p.range.end - p.range.start}
              onPart={(part, e) => p.range && begin(e, { kind: 'range', part, x0: e.clientX, r0: p.range })}
            />
          )}
        </div>
      </div>
      {/* Playhead */}
      <div className="pointer-events-none absolute bottom-2 left-1/2 top-9 z-30 w-0.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" />
    </div>
  )
}

/** Name, show/hide (or mute) and remove for a row; sticks to the left edge while scrolling. */
function TrackHeader({ track, removable, onMuted, onRemove }: { track: Track; removable: boolean; onMuted: (muted: boolean) => void; onRemove: () => void }) {
  const video = track.kind === 'video'
  const Icon = video ? (track.muted ? EyeOff : Eye) : track.muted ? VolumeX : Volume2
  const label = video ? (track.muted ? t('videoEditor.showLayer') : t('videoEditor.hideLayer')) : track.muted ? t('videoEditor.unmuteTrack') : t('videoEditor.muteTrack')
  return (
    // As wide as its controls; opaque, so clips scrolling under it never show through.
    <div
      data-track-header
      className="sticky left-0 z-20 flex h-full w-max items-center gap-1 rounded-r-xl border-r border-white/10 bg-[#0b0b0d] pl-2 pr-2 shadow-[6px_0_10px_-4px_rgba(0,0,0,0.6)]"
    >
      <span className="grid size-6 shrink-0 place-items-center text-white/45" title={t(video ? 'videoEditor.videoLayer' : 'videoEditor.audioTrack')}>
        {video ? <Film className="size-4" /> : <AudioLines className="size-4" />}
      </span>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => onMuted(!track.muted)}
        className={cn('grid size-7 shrink-0 place-items-center rounded-lg transition hover:bg-white/15', track.muted ? 'text-warning' : 'text-white/85')}
      >
        <Icon className="size-4" />
      </button>
      {removable && (
        <button
          type="button"
          aria-label={t('videoEditor.removeTrack')}
          title={t('videoEditor.removeTrack')}
          onClick={onRemove}
          className="grid size-7 shrink-0 place-items-center rounded-lg text-white/55 transition hover:bg-white/15 hover:text-white"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}

/** Empty parts of the base layer: black in the video. */
function BaseGaps({ track, half, pps, total, height }: { track: Track; half: number; pps: number; total: number; height: number }) {
  const gaps: [number, number][] = []
  let end = 0
  for (const c of track.clips) {
    if (c.at - end > 0.01) gaps.push([end, c.at])
    end = Math.max(end, clipEnd(c))
  }
  if (total - end > 0.01) gaps.push([end, total])
  return (
    <>
      {gaps.map(([a, b]) =>
        (b - a) * pps >= 2 ? (
          <div
            key={a}
            className="pointer-events-none absolute top-0 rounded-lg border border-dashed border-white/20 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.06)_0_6px,transparent_6px_12px)]"
            style={{ left: half + a * pps + 1, width: Math.max(0, (b - a) * pps - 2), height }}
          />
        ) : null,
      )}
    </>
  )
}

function ClipBlock({
  clip,
  track,
  sources,
  left,
  width,
  selected,
  movable,
  trimming,
  onSelect,
  onHandle,
  onBodyDown,
}: {
  clip: Clip
  track: Track
  sources: Sources
  left: number
  width: number
  selected: boolean
  movable: boolean
  trimming: boolean
  onSelect: () => void
  onHandle: (edge: 'start' | 'end', e: ReactPointerEvent) => void
  /** Pointer down on the picked clip: drag to move it. */
  onBodyDown: (e: ReactPointerEvent) => void
}) {
  const src = sources[clip.mediaId]
  const video = track.kind === 'video'
  const url = useFilmstrip(video && src ? src.media.url : null, src?.duration ?? 0, STRIP_FRAMES, src?.media.kind === 'image')
  const height = ROW_H[track.kind]
  return (
    <div
      data-clip
      className="absolute top-0"
      // The selected clip stays on top when a trim makes it overlap a neighbour.
      style={{ left, width, height, zIndex: selected ? 10 : undefined }}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    >
      <div
        onPointerDown={movable ? onBodyDown : undefined}
        title={movable ? t('videoEditor.dragToMove') : src?.media.name}
        className={cn(
          'absolute inset-y-0 left-px right-px overflow-hidden rounded-lg',
          video ? 'bg-white/10' : 'bg-teal-700/80',
          selected ? 'ring-2 ring-white' : 'ring-1 ring-black/40',
          movable && 'cursor-move touch-none',
          track.muted && 'opacity-40',
        )}
      >
        {url && src && <Filmstrip url={url} duration={src.duration} start={clip.start} end={clip.end} width={width} height={height} />}
        {!video && (
          <div className="pointer-events-none absolute inset-0 flex items-center gap-1 overflow-hidden px-1.5 text-[10px] text-white/85">
            <AudioLines className="size-3.5 shrink-0" />
            <span className="truncate">{src?.media.name}</span>
          </div>
        )}
        <div className="pointer-events-none absolute right-1 top-0.5 flex gap-1">
          {clip.speed !== 1 && <span className="rounded bg-black/70 px-1 text-[10px] font-semibold leading-4">{speedLabel(clip.speed)}</span>}
          {!video && clip.volume !== 1 && <span className="rounded bg-black/70 px-1 text-[10px] font-semibold leading-4">{Math.round(clip.volume * 100)}%</span>}
          {clip.link && (
            <span className="grid h-4 place-items-center rounded bg-black/60 px-0.5" title={t('videoEditor.linked')}>
              <Link2 className="size-3" />
            </span>
          )}
        </div>
      </div>
      {selected && (
        <>
          <Handle side="start" active={trimming} onPointerDown={(e) => onHandle('start', e)} />
          <Handle side="end" active={trimming} onPointerDown={(e) => onHandle('end', e)} />
        </>
      )}
    </div>
  )
}

function TimeLabel({ player, total }: { player: TimelinePlayer; total: number }) {
  const time = usePlayerTime(player)
  return (
    <span>
      <span className="text-white">{formatTime(time)}</span> / {formatTime(total)}
    </span>
  )
}

/** Second marks above the clips (every 1/5/10/30/60 s depending on zoom). */
function Ruler({ half, pps, total }: { half: number; pps: number; total: number }) {
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * pps >= 64) ?? 1200
  const marks: number[] = []
  for (let s = 0; s <= total + 0.001 && marks.length < 2000; s += step) marks.push(s)
  return (
    <div className="pointer-events-none absolute inset-x-0 -top-5 h-4 text-[10px] tabular-nums text-white/40">
      {marks.map((s) => (
        <span key={s} className="absolute -translate-x-1/2" style={{ left: half + s * pps }}>
          {formatTime(s, 0)}
        </span>
      ))}
    </div>
  )
}

function Handle({ side, active, onPointerDown }: { side: 'start' | 'end'; active: boolean; onPointerDown: (e: ReactPointerEvent) => void }) {
  return (
    <div
      role="button"
      aria-label={side === 'start' ? t('videoEditor.trimStart') : t('videoEditor.trimEnd')}
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()}
      className={cn('absolute inset-y-0 z-10 grid cursor-ew-resize touch-none place-items-center', side === 'start' ? 'left-0' : 'right-0')}
      style={{ width: HANDLE_W + 12, [side === 'start' ? 'marginLeft' : 'marginRight']: -(HANDLE_W / 2 + 6) }}
    >
      <span className={cn('flex h-full w-4 items-center justify-center rounded-md bg-white shadow', active && 'bg-accent')}>
        <span className="h-5 w-0.5 rounded-full bg-black/50" />
      </span>
    </div>
  )
}

/** Selected part of the timeline (GIF): drag inside to move, the edges to resize. */
function RangeBox({ left, width, length, onPart }: { left: number; width: number; length: number; onPart: (part: 'start' | 'end' | 'move', e: ReactPointerEvent) => void }) {
  return (
    <div className="absolute inset-y-0 z-20" style={{ left, width }}>
      <div
        className="absolute inset-0 cursor-grab touch-none rounded-lg border-2 border-accent bg-accent/25 active:cursor-grabbing"
        onPointerDown={(e) => onPart('move', e)}
        onClick={(e) => e.stopPropagation()}
      />
      <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-fg">
        {t('videoEditor.seconds', { value: length.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })}
      </span>
      {(['start', 'end'] as const).map((side) => (
        <div
          key={side}
          role="button"
          aria-label={side === 'start' ? t('videoEditor.rangeStart') : t('videoEditor.rangeEnd')}
          onPointerDown={(e) => onPart(side, e)}
          onClick={(e) => e.stopPropagation()}
          className={cn('absolute inset-y-0 grid w-7 cursor-ew-resize touch-none place-items-center', side === 'start' ? '-left-3.5' : '-right-3.5')}
        >
          <span className="h-full w-2.5 rounded bg-accent" />
        </div>
      ))}
    </div>
  )
}

const aspects = new Map<string, number>()

/** Frames of the clip's part of the video, repeated to fill its width at the right aspect. */
function Filmstrip({ url, duration, start, end, width, height }: { url: string; duration: number; start: number; end: number; width: number; height: number }) {
  const [aspect, setAspect] = useState<number | null>(() => aspects.get(url) ?? null)
  useEffect(() => {
    if (aspects.has(url)) return
    const img = new Image()
    img.onload = () => {
      const a = img.naturalWidth / STRIP_FRAMES / Math.max(1, img.naturalHeight)
      aspects.set(url, a)
      setAspect(a)
    }
    img.src = url
  }, [url])
  if (!aspect || width <= 0 || duration <= 0) return null
  const tileW = height * aspect
  const slots = Math.min(400, Math.max(1, Math.ceil(width / tileW)))
  return (
    <div className="pointer-events-none absolute inset-0 flex">
      {Array.from({ length: slots }, (_, j) => {
        const at = start + (((j + 0.5) * tileW) / width) * (end - start)
        const idx = Math.min(STRIP_FRAMES - 1, Math.max(0, Math.floor((at / duration) * STRIP_FRAMES)))
        return (
          <div
            key={j}
            className="shrink-0"
            style={{
              width: tileW,
              height,
              backgroundImage: `url("${url}")`,
              backgroundSize: `${STRIP_FRAMES * tileW}px ${height}px`,
              backgroundPosition: `${-idx * tileW}px 0`,
            }}
          />
        )
      })}
    </div>
  )
}
