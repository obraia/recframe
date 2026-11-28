import { Ban, Play } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Slider } from '@/components/inputs/Slider'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { toast } from '@/stores/toast'
import {
  allClips,
  blendInto,
  clipAfter,
  clipBefore,
  clipLength,
  DEFAULT_TRANSITION,
  findClip,
  formatTime,
  groupOf,
  MAX_TRANSITION,
  setAllTransitions,
  setTransition,
  type Clip,
  type Project,
  type Track,
  type TransitionKind,
} from './model'
import type { TimelinePlayer } from './player'
import type { ToolContext } from './tools'
import { applyLook, lookKeyframes, transitionLook, TRANSITIONS } from './transitions'

/** A cut between two clips that touch on a track: `to` holds the transition. */
interface Cut {
  track: Track
  from: Clip
  to: Clip
}

/** The cuts at both ends of `clip` (a sound clip uses its picture's: they transition together). */
function cutsOf(p: Project, clip: Clip | null): Cut[] {
  if (!clip) return []
  let found = findClip(p, clip.id)
  if (found?.track.kind === 'audio') {
    const picture = groupOf(p, clip.id)
      .map((c) => findClip(p, c.id))
      .find((f) => f?.track.kind === 'video')
    if (picture) found = picture
  }
  if (!found) return []
  const { track, clip: c } = found
  const before = clipBefore(track, c)
  const after = clipAfter(track, c)
  return [...(before ? [{ track, from: before, to: c }] : []), ...(after ? [{ track, from: c, to: after }] : [])]
}

/** The cut nearest to the playhead. */
const nearest = (cuts: Cut[], time: number) => cuts.reduce<Cut | null>((best, c) => (!best || Math.abs(c.to.at - time) < Math.abs(best.to.at - time) ? c : best), null)

/** Plays the transition with a little before and after it, then pauses. */
function previewCut(player: TimelinePlayer, start: number, end: number) {
  player.seek(Math.max(0, start - 0.75))
  player.play()
  const stopAt = Math.min(player.duration, end + 0.75)
  const off = player.subscribe(() => {
    if (!player.playing) off()
    else if (player.time >= stopAt - 0.02) {
      off()
      player.pause()
    }
  })
}

const floor1 = (v: number) => Math.floor(v * 10 + 1e-6) / 10

/** Transitions tool: the kind and length of the transition at the cut nearest to the playhead. */
export function TransitionPanel({ ctx }: { ctx: ToolContext }) {
  const { project, clip, wide, player, caps } = ctx
  const cuts = cutsOf(project, clip)
  const cutId = useSyncExternalStore(player.subscribe, () => nearest(cuts, player.time)?.to.id ?? '')
  const cut = cuts.find((c) => c.to.id === cutId) ?? cuts[0] ?? null
  const anyTransition = allClips(project).some((c) => c.transition)

  if (!cut) {
    return (
      <div className={cn('flex flex-col', wide ? 'gap-4 pt-2' : 'gap-2 px-4')}>
        <p className="text-sm text-white/70">{t('videoEditor.transitionHint')}</p>
        {anyTransition && <AllButton onClick={() => ctx.set((p) => setAllTransitions(p, null).project)}>{t('videoEditor.transitionNoneAll')}</AllButton>}
      </div>
    )
  }

  // Sound only (an unlinked audio clip): it can only crossfade.
  const audio = cut.track.kind === 'audio'
  const kinds = audio ? [{ kind: 'fade' as const, label: 'videoEditor.transition.crossfade' as const }] : TRANSITIONS.filter((x) => caps.transitions?.includes(x.kind))
  const current = cut.to.transition
  const maxD = Math.max(0.1, floor1(Math.min(MAX_TRANSITION, caps.max_transition_seconds ?? MAX_TRANSITION, clipLength(cut.from), clipLength(cut.to))))
  const duration = Math.min(current?.duration ?? DEFAULT_TRANSITION, maxD)
  const preview = (d: number) => previewCut(player, cut.to.at - d / 2, cut.to.at + d / 2)

  const choose = (kind: TransitionKind | null) => {
    ctx.set((p) => setTransition(p, cut.to.id, kind ? { kind, duration } : null))
    if (kind) preview(duration)
  }

  return (
    <div className={cn('flex flex-col', wide ? 'gap-4 pt-2' : 'gap-2')}>
      <p className={cn('text-xs text-white/60', !wide && 'px-4')}>{t('videoEditor.transitionAt', { at: formatTime(cut.to.at) })}</p>
      <div className={cn('flex gap-2', wide ? 'grid grid-cols-3' : 'overflow-x-auto px-4 pb-1 [scrollbar-width:none]')}>
        <Tile wide={wide} active={!current} label={t('videoEditor.transition.none')} onClick={() => choose(null)}>
          <Ban className="size-5 text-white/60" />
        </Tile>
        {kinds.map(({ kind, label }) => (
          <Tile key={kind} wide={wide} active={current?.kind === kind} label={t(label)} onClick={() => choose(kind)}>
            <Swatch kind={kind} active={current?.kind === kind} />
          </Tile>
        ))}
      </div>
      {current && (
        <div className={cn('flex flex-col gap-2', !wide && 'px-4')}>
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-sm text-white/70">{t('videoEditor.transitionDuration')}</span>
            <div className="min-w-0 flex-1" onPointerUp={ctx.seal}>
              <Slider
                tone="overlay"
                label={t('videoEditor.transitionDuration')}
                value={duration}
                min={Math.min(0.1, maxD)}
                max={maxD}
                step={0.1}
                onChange={(v) => ctx.set((p) => setTransition(p, cut.to.id, { kind: current.kind, duration: v }), `transition:${cut.to.id}`)}
                valueText={(v) => t('videoEditor.seconds', { value: v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
                bubble
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const b = blendInto(cut.track, cut.to)
                if (b) previewCut(player, b.start, b.end)
              }}
              aria-label={t('videoEditor.transitionPreview')}
              title={t('videoEditor.transitionPreview')}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <Play className="ml-0.5 size-4 fill-current" />
            </button>
          </div>
          {!audio && (
            <div className={cn('grid gap-2', wide ? 'grid-cols-1' : 'grid-cols-2')}>
              <AllButton
                onClick={() => {
                  const { project: next, cuts: n } = setAllTransitions(project, { kind: current.kind, duration })
                  ctx.set(next)
                  toast.success(t('videoEditor.transitionAllDone', { n }))
                }}
              >
                {t('videoEditor.transitionAll')}
              </AllButton>
              {anyTransition && <AllButton onClick={() => ctx.set((p) => setAllTransitions(p, null).project)}>{t('videoEditor.transitionNoneAll')}</AllButton>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function AllButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="min-h-10 w-full truncate rounded-xl bg-white/10 px-2 text-sm font-medium transition hover:bg-white/20">
      {children}
    </button>
  )
}

function Tile({ wide, active, label, onClick, children }: { wide: boolean; active: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn('group flex shrink-0 flex-col items-center gap-1', wide ? 'w-full' : 'w-[76px]')} title={label}>
      <span className={cn('grid aspect-video w-full place-items-center overflow-hidden rounded-lg bg-white/5 ring-2 transition', active ? 'ring-white' : 'ring-transparent group-hover:ring-white/30')}>{children}</span>
      <span className={cn('w-full truncate text-center text-[11px]', active ? 'font-semibold text-white' : 'text-white/70')}>{label}</span>
    </button>
  )
}

/** Two cards showing the transition: looping when chosen or hovered, a still otherwise. */
function Swatch({ kind, active }: { kind: TransitionKind; active: boolean }) {
  const a = useRef<HTMLDivElement>(null)
  const b = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState(false)
  const playing = active || hover
  useEffect(() => {
    const els = [
      [a.current, 'from'],
      [b.current, 'to'],
    ] as const
    if (!playing) {
      const look = transitionLook(kind, 0.45)
      for (const [el, side] of els) if (el) applyLook(el, look[side])
      return
    }
    const anims = els.flatMap(([el, side]) => {
      if (!el) return []
      applyLook(el, null)
      el.style.visibility = 'visible'
      return [el.animate(lookKeyframes(kind, side), { duration: 1800, iterations: Infinity })]
    })
    return () => anims.forEach((x) => x.cancel())
  }, [kind, playing])
  return (
    <span
      className={cn('relative block size-full overflow-hidden', kind === 'fadewhite' ? 'bg-white' : 'bg-black')}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <div ref={a} className="invisible absolute inset-0 grid place-items-center bg-linear-to-br from-amber-300 to-rose-500 text-xs font-bold text-black/60">
        A
      </div>
      <div ref={b} className="invisible absolute inset-0 grid place-items-center bg-linear-to-br from-sky-300 to-indigo-500 text-xs font-bold text-black/60">
        B
      </div>
    </span>
  )
}
