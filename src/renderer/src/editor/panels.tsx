import {
  CopyPlus,
  FlipHorizontal2,
  Layers,
  Plus,
  RotateCcw,
  RotateCcwSquare,
  RotateCwSquare,
  SquareSplitHorizontal,
  Trash2,
  UnfoldHorizontal,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Slider } from '@/components/inputs/Slider'
import { ChipButton, Chips, PanelButton } from '@/photo/controls'
import { ASPECTS } from '@/photo/model'
import type { MessageKey } from '@/i18n'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import {
  MAX_TRACKS,
  MAX_VOLUME,
  NO_FRAME,
  SPEEDS,
  clipLength,
  closeGaps,
  duplicateClip,
  findClip,
  flipHorizontal,
  formatTime,
  groupOf,
  hasGaps,
  isSilent,
  removeClip,
  rotateLeft,
  rotateRight,
  setAllMuted,
  setAllSpeeds,
  setSpeed,
  setVolume,
  speedLabel,
  unlink,
  withAspect,
  type Clip,
  type Project,
} from './model'
import type { ToolContext } from './tools'

/** The panels of the editor tools (see the registry in ./tools.ts). */

function Buttons({ children, wide, cols = 4 }: { children: ReactNode; wide: boolean; cols?: number }) {
  return <div className={cn('grid gap-2', wide ? 'grid-cols-2' : cols === 3 ? 'grid-cols-3 px-4' : 'grid-cols-4 px-4')}>{children}</div>
}

// --- Trim / split / merge ----------------------------------------------------------------------------

export function TrimPanel({ ctx }: { ctx: ToolContext }) {
  const { clip, project, wide } = ctx
  const linked = clip ? groupOf(project, clip.id).length > 1 : false
  const kind = clip ? findClip(project, clip.id)?.track.kind : undefined
  return (
    <div className={cn('flex flex-col', wide ? 'gap-4 pt-2' : 'gap-2')}>
      <Buttons wide={wide}>
        <PanelButton stacked icon={SquareSplitHorizontal} label={t('videoEditor.split')} onClick={ctx.split} />
        <PanelButton stacked icon={Trash2} label={t('videoEditor.deleteClip')} onClick={() => clip && ctx.set((p) => removeClip(p, clip.id))} />
        <PanelButton stacked icon={CopyPlus} label={t('videoEditor.duplicate')} onClick={() => clip && ctx.set((p) => duplicateClip(p, clip.id))} />
        <PanelButton stacked icon={Plus} label={t('videoEditor.add')} onClick={() => ctx.openPicker('append')} />
      </Buttons>
      <div className={cn('grid gap-2', wide ? 'grid-cols-1' : 'grid-cols-2 px-4')}>
        <WideButton icon={Layers} disabled={project.tracks.length + 2 > MAX_TRACKS} onClick={() => ctx.openPicker('layer')}>
          {t('videoEditor.addLayer')}
        </WideButton>
        {linked && (
          <WideButton icon={Unlink} onClick={() => clip && ctx.set((p) => unlink(p, clip.id))}>
            {kind === 'audio' ? t('videoEditor.unlinkVideo') : t('videoEditor.unlinkAudio')}
          </WideButton>
        )}
        {hasGaps(project) && (
          <WideButton icon={UnfoldHorizontal} onClick={() => ctx.set(closeGaps)}>
            {t('videoEditor.closeGaps')}
          </WideButton>
        )}
      </div>
      {clip && <ClipInfo clip={clip} project={project} wide={wide} />}
    </div>
  )
}

function WideButton({ icon: Icon, onClick, disabled, children }: { icon: typeof Plus; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-10 w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-white/10 px-2 text-sm font-medium transition hover:bg-white/20 disabled:opacity-40"
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{children}</span>
    </button>
  )
}

/** Which clip the tools act on. */
function ClipInfo({ clip, project, wide }: { clip: Clip; project: Project; wide: boolean }) {
  const track = findClip(project, clip.id)?.track
  const layers = project.tracks.filter((t) => t.kind === track?.kind)
  const n = track ? layers.indexOf(track) + 1 : 0
  const name = track?.kind === 'audio' ? t('videoEditor.audioTrackN', { n }) : t('videoEditor.layerN', { n: layers.length - n + 1 })
  return (
    <p className={cn('text-center text-xs text-white/70', !wide && 'px-4')}>
      {t('videoEditor.clipInfo', { track: name, at: formatTime(clip.at), length: formatTime(clipLength(clip)) })}
    </p>
  )
}

// --- Speed --------------------------------------------------------------------------------------------

export function SpeedPanel({ ctx }: { ctx: ToolContext }) {
  const { clip, wide, caps } = ctx
  const speeds = SPEEDS.filter((s) => s >= caps.min_speed && s <= caps.max_speed)
  const apply = (speed: number, all: boolean) => ctx.set((p) => (all ? setAllSpeeds(p, speed) : clip ? setSpeed(p, clip.id, speed) : p))
  return (
    <div className={cn('flex flex-col', wide ? 'gap-4 pt-2' : 'gap-2')}>
      <Chips wide={wide}>
        {speeds.map((s) => (
          <ChipButton key={s} active={clip?.speed === s} onClick={() => apply(s, false)}>
            {speedLabel(s)}
          </ChipButton>
        ))}
      </Chips>
      <div className={cn('flex flex-wrap items-center gap-2', !wide && 'px-4')}>
        <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20" onClick={() => clip && apply(clip.speed, true)}>
          {t('videoEditor.speedAll')}
        </button>
        <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20" onClick={ctx.split}>
          {t('videoEditor.split')}
        </button>
      </div>
    </div>
  )
}

// --- Frame: crop, rotate, mirror --------------------------------------------------------------------------

/** Social formats first: the reason most people crop a video. */
const VIDEO_ASPECTS: { id: string; label: MessageKey | null; text?: string; ratio: number | 'original' | null }[] = [
  ASPECTS.find((a) => a.id === 'free')!,
  ASPECTS.find((a) => a.id === 'original')!,
  { id: '9:16', label: 'videoEditor.aspectStories', ratio: 9 / 16 },
  ASPECTS.find((a) => a.id === '1:1')!,
  { id: '4:5', label: null, text: '4:5', ratio: 4 / 5 },
  ASPECTS.find((a) => a.id === '16:9')!,
  ASPECTS.find((a) => a.id === '4:3')!,
  ASPECTS.find((a) => a.id === '3:4')!,
]

export function FramePanel({ ctx }: { ctx: ToolContext }) {
  const { project, wide, frameSize } = ctx
  const f = project.frame
  const aspectId = (() => {
    if (f.aspect === null) return 'free'
    const a = VIDEO_ASPECTS.find((x) => typeof x.ratio === 'number' && Math.abs(x.ratio - (f.aspect ?? 0)) < 0.001)
    if (a) return a.id
    return Math.abs(f.aspect - frameSize.w / frameSize.h) < 0.001 ? 'original' : null
  })()
  const choose = (ratio: number | 'original' | null) =>
    ctx.set((p) => ({ ...p, frame: withAspect(p.frame, ratio === 'original' ? frameSize.w / frameSize.h : ratio, frameSize) }))
  return (
    <div className={cn('flex flex-col', wide ? 'gap-5 pt-2' : 'gap-2')}>
      <Buttons wide={wide}>
        <PanelButton stacked icon={RotateCcwSquare} label={t('videoEditor.rotateLeft')} onClick={() => ctx.set((p) => ({ ...p, frame: rotateLeft(p.frame) }))} />
        <PanelButton stacked icon={RotateCwSquare} label={t('videoEditor.rotateRight')} onClick={() => ctx.set((p) => ({ ...p, frame: rotateRight(p.frame) }))} />
        <PanelButton stacked icon={FlipHorizontal2} label={t('videoEditor.flip')} onClick={() => ctx.set((p) => ({ ...p, frame: flipHorizontal(p.frame) }))} />
        <PanelButton stacked icon={RotateCcw} label={t('videoEditor.resetFrame')} onClick={() => ctx.set((p) => ({ ...p, frame: NO_FRAME }))} />
      </Buttons>
      <div>
        {wide && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/50">{t('editor.aspect')}</h3>}
        <Chips wide={wide}>
          {VIDEO_ASPECTS.map((a) => (
            <ChipButton key={a.id} active={aspectId === a.id} onClick={() => choose(a.ratio)}>
              {a.label ? t(a.label) : a.text}
            </ChipButton>
          ))}
        </Chips>
      </div>
    </div>
  )
}

// --- Audio ---------------------------------------------------------------------------------------------

export function AudioPanel({ ctx }: { ctx: ToolContext }) {
  const { project, clip, wide } = ctx
  const silent = isSilent(project)
  // The sound of the clip: itself on an audio track, or the sound linked to a picture.
  const sound = clip ? groupOf(project, clip.id).find((c) => findClip(project, c.id)?.track.kind === 'audio') : undefined
  const pct = (v: number) => `${Math.round(v * 100)}%`
  return (
    <div className={cn('flex flex-col', wide ? 'gap-4 pt-2' : 'gap-2')}>
      {sound && (
        <div className={cn(!wide && 'px-4')}>
          <div className="flex items-center justify-between text-sm">
            <span className="text-white/70">{t('videoEditor.volume')}</span>
            <button type="button" className="tabular-nums" onClick={() => ctx.set((p) => setVolume(p, sound.id, 1))} title={t('editor.resetValue')}>
              {pct(sound.volume)}
            </button>
          </div>
          <div onPointerUp={ctx.seal}>
            <Slider tone="overlay" label={t('videoEditor.volume')} value={sound.volume} min={0} max={MAX_VOLUME} step={0.05} onChange={(v) => ctx.set((p) => setVolume(p, sound.id, v), `volume:${sound.id}`)} valueText={pct} bubble />
          </div>
        </div>
      )}
      <Buttons wide={wide} cols={3}>
        <PanelButton stacked icon={silent ? Volume2 : VolumeX} label={silent ? t('videoEditor.unmuteAll') : t('videoEditor.muteAll')} onClick={() => ctx.set((p) => setAllMuted(p, !silent))} />
        <PanelButton stacked icon={Plus} label={t('videoEditor.addAudio')} onClick={() => ctx.openPicker('layer', 'imports')} />
      </Buttons>
    </div>
  )
}
