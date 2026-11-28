import { AlertTriangle, Play } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CropOverlay } from '@/photo/CropOverlay'
import { t } from '@/i18n'
import { cursorTrack, drawCursor } from './cursor'
import { audioTracks, canvasOf, cropRect, fromCentered, playersOf, sourceTimeAt, toCentered, turned, videoTracks, type Project, type Size, type Sources } from './model'
import { useActiveMedia, usePlaying, type TimelinePlayer } from './player'
import { applyLook, containRect, picturesAt } from './render'
import type { VideoRect } from './types'

interface Props {
  project: Project
  sources: Sources
  player: TimelinePlayer
  /** Show the whole frame with the crop handles. */
  cropping: boolean
  onCrop: (crop: VideoRect | null, tag: string) => void
  onCropEnd: () => void
  /** Real duration/size of a video, once its metadata loads (fills gaps in the index). */
  onMetadata: (mediaId: string, duration: number, size: Size) => void
}

/** Largest box of ratio `r` inside `avail`. */
function fit(r: number, avail: Size): Size {
  if (avail.w <= 0 || avail.h <= 0 || !Number.isFinite(r) || r <= 0) return { w: 0, h: 0 }
  const w = Math.min(avail.w, avail.h * r)
  return { w: Math.round(w), h: Math.round(w / r) }
}

/**
 * Live preview: one muted `<video>` per video used on a layer (two when a transition joins parts of
 * the same video), fitted into the canvas like the export does, then turned/mirrored and cropped
 * with CSS; one hidden `<audio>` per audio track and video for the sound. The player shows the
 * picture(s) of the moment and styles them during transitions.
 */
export function Stage({ project, sources, player, cropping, onCrop, onCropEnd, onMetadata }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 })
  const [failed, setFailed] = useState<Record<string, boolean>>({})
  const active = useActiveMedia(player)
  const playing = usePlaying(player)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { frame } = project
  const canvas = canvasOf(project, sources)
  const fs = turned(canvas, frame.rot)
  const view = cropping ? { x: 0, y: 0, w: fs.w, h: fs.h } : cropRect(frame, fs)
  const pad = cropping ? 28 : 12
  const box = fit(view.w / view.h, { w: stage.w - pad * 2, h: stage.h - pad * 2 })
  const k = view.w > 0 ? box.w / view.w : 0
  const transform = `${frame.flip ? 'scaleX(-1) ' : ''}rotate(${-90 * frame.rot}deg)`

  return (
    <div ref={ref} className="relative min-h-0 flex-1 overflow-hidden" onClick={() => !cropping && player.toggle()}>
      <div
        className="absolute overflow-hidden bg-black"
        style={{ width: box.w, height: box.h, left: (stage.w - box.w) / 2, top: (stage.h - box.h) / 2 }}
      >
        {/* The turned frame, shifted so the crop fills the box. */}
        <div className="absolute" style={{ width: fs.w * k, height: fs.h * k, left: -view.x * k, top: -view.y * k }}>
          <div
            className="absolute overflow-hidden"
            style={{
              width: canvas.w * k,
              height: canvas.h * k,
              left: ((fs.w - canvas.w) * k) / 2,
              top: ((fs.h - canvas.h) * k) / 2,
              transform,
            }}
          >
            <div ref={player.backdropRef()} className="absolute inset-0" />
            {playersOf(videoTracks(project)).map((el) => {
                const { mediaId: id, slot } = el
                const src = sources[id]
                if (!src) return null
                if (src.media.kind === 'image')
                  return (
                    <img
                      key={`${id}:${slot}`}
                      ref={player.imageRef(id, slot)}
                      src={src.media.url}
                      alt=""
                      draggable={false}
                      onError={() => setFailed((f) => ({ ...f, [id]: true }))}
                      // Transparent pictures show over black, like in the export.
                      className="invisible absolute inset-0 size-full bg-black object-contain"
                    />
                  )
                return (
                  <video
                    key={`${id}:${slot}`}
                    ref={player.videoRef(id, slot)}
                    src={src.media.url}
                    preload="auto"
                    playsInline
                    disablePictureInPicture
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget
                      if (Number.isFinite(v.duration)) onMetadata(id, v.duration, { w: v.videoWidth, h: v.videoHeight })
                    }}
                    onError={() => setFailed((f) => ({ ...f, [id]: true }))}
                    // The player shows it (`visibility`) when it plays.
                    className="invisible absolute inset-0 size-full bg-black object-contain"
                  />
                )
              })}
            <CursorLayer project={project} sources={sources} player={player} canvas={canvas} width={canvas.w * k} height={canvas.h * k} />
          </div>
        </div>
        {/* Sound: one element per audio track and video (the pictures above are always muted). */}
        {audioTracks(project).flatMap((track) =>
          playersOf([track]).map((el) => {
            const { mediaId: id, slot } = el
            const src = sources[id]
            return src ? <audio key={`${track.id}:${id}:${slot}`} ref={player.audioRef(track.id, id, slot)} src={src.media.url} preload="auto" className="hidden" /> : null
          }),
        )}
        {cropping && (
          <CropOverlay
            box={box}
            frame={fs}
            crop={toCentered(frame.crop, fs)}
            angle={0}
            aspect={frame.aspect}
            onChange={(c, tag) => onCrop(fromCentered(c, fs), tag)}
            onEnd={onCropEnd}
          />
        )}
      </div>
      {!playing && !cropping && !failed[active] && box.w > 0 && (
        <span className="pointer-events-none absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 backdrop-blur-sm">
          <Play className="ml-1 size-8 fill-current" />
        </span>
      )}
      {failed[active] && (
        <p className="absolute inset-x-4 top-4 mx-auto flex max-w-md items-start gap-2 rounded-xl bg-black/80 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          {t('videoEditor.previewUnavailable')}
        </p>
      )}
    </div>
  )
}

/**
 * The recorded cursor and clicks over the picture, drawn by the same code as the export, on every
 * frame of the player.
 */
function CursorLayer({ project, sources, player, canvas, width, height }: { project: Project; sources: Sources; player: TimelinePlayer; canvas: Size; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = ref.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || width <= 0 || height <= 0) return
    const dpr = window.devicePixelRatio || 1
    el.width = Math.round(width * dpr)
    el.height = Math.round(height * dpr)
    const draw = () => {
      const time = player.time
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.scale((width * dpr) / canvas.w, (height * dpr) / canvas.h)
      for (const { clip, look } of picturesAt(project, time).layers) {
        const media = sources[clip.mediaId]?.media
        if (!media || look.opacity <= 0) continue
        const rect = containRect({ w: media.width, h: media.height }, canvas)
        ctx.save()
        applyLook(ctx, look, canvas.w, canvas.h)
        drawCursor(ctx, cursorTrack(media.events, project.cursor.smoothing, !!media.take?.preset.mobile), project.cursor, sourceTimeAt(clip, time), rect, rect.w / (media.pageWidth ?? rect.w))
        ctx.restore()
      }
    }
    draw()
    return player.subscribe(draw)
  }, [project, sources, player, canvas.w, canvas.h, width, height])
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-10 size-full" />
}
