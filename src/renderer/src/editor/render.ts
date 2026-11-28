import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  StreamTarget,
  UrlSource,
  VideoSampleSink,
  WebMOutputFormat,
  type InputVideoTrack,
  type Quality,
  type StreamTargetChunk,
  type VideoSample,
} from 'mediabunny'
import { t } from '@/i18n'
import { cursorTrack, drawCursor } from './cursor'
import {
  audioTracks,
  blendAt,
  blendInto,
  canvasOf,
  clipAfter,
  clipEnd,
  cropRect,
  outputFrame,
  pictureAt,
  scaled,
  sourceTimeAt,
  totalDuration,
  turned,
  type Clip,
  type Project,
  type Size,
  type Sources,
} from './model'
import { PLAIN, transitionLook, type Look } from './transitions'

/**
 * Renders the edited timeline to a file, frame by frame, in the app: every source video is decoded
 * once in order (Mediabunny + WebCodecs), each output frame is drawn on a canvas the way the preview
 * shows it (layers, transitions, crop/turn/mirror, cursor and clicks), and encoded on the GPU. The
 * sound is mixed with an `OfflineAudioContext`.
 */

export type ExportFormat = 'mp4' | 'webm'
export type ExportQuality = 'max' | 'high' | 'medium' | 'small'

export interface ExportSettings {
  format: ExportFormat
  /** Short side of the result (`null` = the recording's own size). */
  shortSide: number | null
  fps: 24 | 30 | 60
  quality: ExportQuality
}

export const QUALITIES: Record<ExportQuality, Quality> = { max: QUALITY_VERY_HIGH, high: QUALITY_HIGH, medium: QUALITY_MEDIUM, small: QUALITY_LOW }

const SAMPLE_RATE = 48_000

export function exportSize(p: Project, sources: Sources, s: Pick<ExportSettings, 'shortSide'>): Size {
  return scaled(outputFrame(p, sources), s.shortSide)
}

/** What the picture shows at output time `t` (same rules as the preview's player). */
export function picturesAt(p: Project, t: number): { layers: { clip: Clip; look: Look }[]; backdrop: string } {
  const shown = pictureAt(p, t)
  if (!shown) return { layers: [], backdrop: '' }
  const blend = blendAt(shown.track, t)
  if (!blend) return { layers: [{ clip: shown.clip, look: PLAIN }], backdrop: '' }
  const look = transitionLook(blend.kind, (t - blend.start) / (blend.end - blend.start))
  const layers = [
    { clip: blend.from, look: look.from },
    { clip: blend.to, look: look.to },
  ].sort((a, b) => a.look.z - b.look.z)
  return { layers, backdrop: look.backdrop }
}

/** Largest rect of `src`'s ratio centered in `box` (CSS `object-fit: contain`). */
export function containRect(src: Size, box: Size): { x: number; y: number; w: number; h: number } {
  if (src.w <= 0 || src.h <= 0) return { x: 0, y: 0, w: box.w, h: box.h }
  const k = Math.min(box.w / src.w, box.h / src.h)
  const w = src.w * k
  const h = src.h * k
  return { x: (box.w - w) / 2, y: (box.h - h) / 2, w, h }
}

/** Applies a transition look to the context, in the canvas space (`cw`×`ch`). */
export function applyLook(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, look: Look, cw: number, ch: number) {
  ctx.globalAlpha = look.opacity
  if (look.tx || look.ty) ctx.translate(look.tx * cw, look.ty * ch)
  if (look.clip) {
    ctx.beginPath()
    if ('circle' in look.clip) {
      ctx.arc(cw / 2, ch / 2, (look.clip.circle * Math.hypot(cw, ch)) / 2, 0, Math.PI * 2)
    } else {
      const [top, right, bottom, left] = look.clip.inset
      ctx.rect(left * cw, top * ch, cw * (1 - left - right), ch * (1 - top - bottom))
    }
    ctx.clip()
  }
}

export interface ExportProgress {
  /** 0..1 */
  progress: number
  stage: 'audio' | 'video' | 'finishing'
}

/** Renders `project` into the open file `file` (closed at the end, deleted on failure or cancel). */
export async function renderProject(
  project: Project,
  sources: Sources,
  settings: ExportSettings,
  file: number,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  const api = window.recorder
  const inputs = new Map<string, Input>()
  const input = (mediaId: string) => {
    let i = inputs.get(mediaId)
    if (!i) {
      const url = sources[mediaId]?.media.url
      if (!url) throw new Error(t('export.missingSource'))
      i = new Input({ source: new UrlSource(url), formats: ALL_FORMATS })
      inputs.set(mediaId, i)
    }
    return i
  }
  let output: Output | null = null
  try {
    const total = totalDuration(project)
    if (total <= 0) throw new Error(t('export.emptyTimeline'))
    const size = exportSize(project, sources, settings)
    const fps = settings.fps
    const frames = Math.max(1, Math.round(total * fps))

    // --- Sound -------------------------------------------------------------------------------------
    onProgress({ progress: 0, stage: 'audio' })
    const mix = await mixAudio(project, sources, total, input, signal)

    // --- Output ------------------------------------------------------------------------------------
    const writable = new WritableStream<StreamTargetChunk>({ write: (c) => api.file.write(file, c.position, c.data) })
    output = new Output({
      format: settings.format === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }),
      target: new StreamTarget(writable, { chunked: true, chunkSize: 8 * 1024 * 1024 }),
    })
    const canvas = new OffscreenCanvas(size.w, size.h)
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('2D canvas unavailable')
    ctx.imageSmoothingQuality = 'high'
    const video = new CanvasSource(canvas, { codec: settings.format === 'webm' ? 'vp9' : 'avc', bitrate: QUALITIES[settings.quality], keyFrameInterval: 2 })
    output.addVideoTrack(video, { frameRate: fps })
    let audio: AudioBufferSource | null = null
    if (mix) {
      audio = new AudioBufferSource({ codec: settings.format === 'webm' ? 'opus' : 'aac', bitrate: settings.quality === 'small' ? 96_000 : 192_000 })
      output.addAudioTrack(audio)
    }
    await output.start()
    // The sound goes in by the second, interleaved with the picture.
    let audioSent = 0
    const sendAudio = async (until: number) => {
      if (!audio || !mix) return
      while (audioSent < mix.duration && audioSent < until) {
        await audio.add(slice(mix, audioSent, Math.min(mix.duration, audioSent + 1)))
        audioSent += 1
      }
      if (audioSent >= mix.duration) {
        audio.close()
        audio = null
      }
    }

    // --- Picture -----------------------------------------------------------------------------------
    // Which source time each clip shows on each output frame: every clip is then decoded in order.
    const times = new Map<string, number[]>()
    const plan: { layers: { clip: Clip; look: Look }[]; backdrop: string }[] = []
    for (let k = 0; k < frames; k++) {
      const t = (k + 0.5) / fps
      const at = picturesAt(project, Math.min(t, total - 1e-6))
      plan.push(at)
      for (const { clip } of at.layers) {
        const d = sources[clip.mediaId]?.duration ?? Infinity
        const list = times.get(clip.id) ?? []
        list.push(Math.min(Math.max(0, sourceTimeAt(clip, t)), Math.max(0, d - 0.001)))
        times.set(clip.id, list)
      }
    }
    const clips = new Map(project.tracks.flatMap((tr) => tr.clips.map((c) => [c.id, c] as const)))
    const tracks = new Map<string, InputVideoTrack>()
    const readers = new Map<string, AsyncGenerator<VideoSample | null, void, unknown>>()
    const reader = async (clip: Clip) => {
      let r = readers.get(clip.id)
      if (!r) {
        let track = tracks.get(clip.mediaId)
        if (!track) {
          const vt = await input(clip.mediaId).getPrimaryVideoTrack()
          if (!vt) throw new Error(t('export.noVideo'))
          tracks.set(clip.mediaId, (track = vt))
        }
        r = new VideoSampleSink(track).samplesAtTimestamps(times.get(clip.id) ?? [])
        readers.set(clip.id, r)
      }
      return r
    }

    // Pictures, decoded once.
    const bitmaps = new Map<string, Promise<ImageBitmap>>()
    const bitmap = (url: string) => {
      let b = bitmaps.get(url)
      if (!b) {
        b = fetch(url)
          .then((res) => res.blob())
          .then((blob) => createImageBitmap(blob))
        bitmaps.set(url, b)
      }
      return b
    }

    const canvasSize = canvasOf(project, sources)
    const fs = turned(canvasSize, project.frame.rot)
    const crop = cropRect(project.frame, fs)
    for (let k = 0; k < frames; k++) {
      if (signal.aborted) throw new DOMException('cancelado', 'AbortError')
      const { layers, backdrop } = plan[k]!
      const t = (k + 0.5) / fps
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, size.w, size.h)
      // Output pixels ← the crop of the turned frame ← the canvas, turned and mirrored about its center.
      ctx.scale(size.w / crop.w, size.h / crop.h)
      ctx.translate(-crop.x + fs.w / 2, -crop.y + fs.h / 2)
      if (project.frame.flip) ctx.scale(-1, 1)
      ctx.rotate((-Math.PI / 2) * project.frame.rot)
      ctx.translate(-canvasSize.w / 2, -canvasSize.h / 2)
      if (backdrop) {
        ctx.fillStyle = backdrop
        ctx.fillRect(0, 0, canvasSize.w, canvasSize.h)
      }
      for (const { clip, look } of layers) {
        const src = sources[clip.mediaId]
        if (src?.media.kind === 'image') {
          if (look.opacity <= 0) continue
          // A picture over black, like the preview's element.
          const bmp = await bitmap(src.media.url)
          const rect = containRect({ w: bmp.width, h: bmp.height }, canvasSize)
          ctx.save()
          applyLook(ctx, look, canvasSize.w, canvasSize.h)
          ctx.fillStyle = '#000'
          ctx.fillRect(0, 0, canvasSize.w, canvasSize.h)
          ctx.drawImage(bmp, rect.x, rect.y, rect.w, rect.h)
          ctx.restore()
          continue
        }
        const r = await reader(clips.get(clip.id) ?? clip)
        const next = await r.next()
        const sample = next.done ? null : next.value
        if (!sample || look.opacity <= 0) {
          sample?.close()
          continue
        }
        const rect = containRect({ w: sample.displayWidth, h: sample.displayHeight }, canvasSize)
        ctx.save()
        applyLook(ctx, look, canvasSize.w, canvasSize.h)
        sample.draw(ctx, rect.x, rect.y, rect.w, rect.h)
        sample.close()
        if (src) {
          const media = src.media
          drawCursor(ctx, cursorTrack(media.events, project.cursor.smoothing, !!media.take?.preset.mobile), project.cursor, sourceTimeAt(clip, t), rect, rect.w / (media.pageWidth ?? rect.w))
        }
        ctx.restore()
      }
      await video.add(k / fps, 1 / fps)
      await sendAudio(k / fps + 1)
      if (k % 5 === 0) onProgress({ progress: (k + 1) / frames, stage: 'video' })
    }
    video.close()
    await sendAudio(Infinity)
    onProgress({ progress: 1, stage: 'finishing' })
    for (const r of readers.values()) await r.return()
    await output.finalize()
    await api.file.close(file)
  } catch (e) {
    await output?.cancel().catch(() => undefined)
    await api.file.abort(file)
    throw e
  } finally {
    for (const i of inputs.values()) i.dispose()
  }
}

/** Seconds `[a, b)` of `buf` as a new buffer. */
function slice(buf: AudioBuffer, a: number, b: number): AudioBuffer {
  const from = Math.floor(a * buf.sampleRate)
  const to = Math.min(buf.length, Math.floor(b * buf.sampleRate))
  const out = new AudioBuffer({ length: Math.max(1, to - from), numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate })
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(from, to), c)
  return out
}

/** The sound of the timeline, or `null` when it is silent. */
async function mixAudio(project: Project, sources: Sources, total: number, input: (mediaId: string) => Input, signal: AbortSignal): Promise<AudioBuffer | null> {
  const tracks = audioTracks(project).filter((t) => !t.muted && t.clips.length)
  if (!tracks.length) return null
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SAMPLE_RATE), SAMPLE_RATE)
  let any = false
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (signal.aborted) throw new DOMException('cancelado', 'AbortError')
      if (!sources[clip.mediaId]?.media.hasAudio) continue
      const at = await input(clip.mediaId).getPrimaryAudioTrack()
      if (!at) continue
      // Half a transition before the cut and half after it, crossfading (equal power) with the neighbour.
      const into = blendInto(track, clip)
      const after = clipAfter(track, clip)
      const out = after ? blendInto(track, after) : null
      const a = into ? into.start : clip.at
      const b = out ? out.end : clipEnd(clip)
      const srcA = Math.max(0, sourceTimeAt(clip, a))
      const srcB = sourceTimeAt(clip, b)
      const gain = ctx.createGain()
      gain.connect(ctx.destination)
      const g = gain.gain
      const steps = 24
      g.setValueAtTime(clip.volume, 0)
      if (into) {
        for (let i = 0; i <= steps; i++) g.setValueAtTime(clip.volume * Math.sin((i / steps) * (Math.PI / 2)), into.start + ((into.end - into.start) * i) / steps)
      }
      if (out) {
        for (let i = 0; i <= steps; i++) g.setValueAtTime(clip.volume * Math.cos((i / steps) * (Math.PI / 2)), out.start + ((out.end - out.start) * i) / steps)
      }
      for await (const { buffer, timestamp } of new AudioBufferSink(at).buffers(srcA, srcB)) {
        const node = ctx.createBufferSource()
        node.buffer = buffer
        node.playbackRate.value = clip.speed
        node.connect(gain)
        const skip = Math.max(0, srcA - timestamp)
        const when = a + (timestamp + skip - srcA) / clip.speed
        const dur = Math.min(buffer.duration - skip, srcB - (timestamp + skip))
        if (dur <= 0) continue
        node.start(Math.max(0, when), skip, dur)
        any = true
      }
    }
  }
  if (!any) return null
  return ctx.startRendering()
}
