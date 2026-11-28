import { ALL_FORMATS, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, StreamTarget, UrlSource, type StreamTargetChunk } from 'mediabunny'
import type { InputEvent, Preset, Take } from '@shared/types'
import { captureDensity, MAX_CAPTURE_SCALE } from '@/browser/presets'
import { getLocale, t } from '@/i18n'

const api = () => window.recorder

export interface RecordOptions {
  preset: Preset
  /** Scale the page is shown at (≤ 1): the capture renders it at most at 2× of that. */
  viewScale: number
  fps: 30 | 60
  audio: boolean
  url: string
  title: string
}

/** H.264 (+ AAC) in MP4, from the most to the least specific; the first the browser takes is used. */
function mimeType(audio: boolean): string | null {
  const a = audio ? ',mp4a.40.2' : ''
  const candidates = [`video/mp4;codecs=avc1.640034${a}`, `video/mp4;codecs=avc1.640033${a}`, `video/mp4;codecs=avc1.640028${a}`, `video/mp4;codecs=avc1${a}`, 'video/mp4']
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? null
}

/**
 * Waits until the capture renders at the asked size: its first frames come at 1× and only then at
 * the HiDPI scale, and `MediaRecorder` keeps the size of the first frame it gets.
 */
async function settle(track: MediaStreamVideoTrack, width: number, timeoutMs: number): Promise<number> {
  const probe = track.clone()
  const reader = new MediaStreamTrackProcessor({ track: probe }).readable.getReader()
  const until = performance.now() + timeoutMs
  let got = 0
  try {
    while (performance.now() < until) {
      const next = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, until - performance.now())))])
      if (!next || next.done || !next.value) break
      got = next.value.displayWidth
      next.value.close()
      if (got >= width - 2) break
    }
  } finally {
    void reader.cancel().catch(() => undefined)
    probe.stop()
  }
  return got
}

/**
 * Records the page: the main process hands the page to the next screen capture request (tab capture:
 * the page alone, no cursor, rendered at the emulated size) and Chromium's `MediaRecorder` encodes it
 * to H.264/AAC on the hardware encoder, right in the capture pipeline — frames never come through
 * JavaScript, so a page that keeps the GPU busy (WebGL) still records smoothly. The fragmented MP4 it
 * makes is written to disk as it grows and remuxed into a plain MP4 (no re-encoding) at the end.
 * Meanwhile what the user does on the page is logged with wall-clock times, aligned afterwards to the
 * first frame.
 */
export class Recording {
  private events: InputEvent[] = []
  private offInput: () => void
  private stopped = false
  private writes: Promise<void> = Promise.resolve()
  private position = 0
  /** Wall-clock time (Unix ms) recording started (≈ the first frame). */
  private startedAt = 0
  readonly error: Promise<never>

  private constructor(
    readonly takeId: string,
    private readonly file: number,
    private readonly stream: MediaStream,
    private readonly recorder: MediaRecorder,
    private readonly opts: RecordOptions,
  ) {
    this.offInput = api().browser.onInput((e) => this.events.push(e))
    this.error = new Promise<never>((_, reject) => {
      recorder.addEventListener('error', (e) => reject((e as ErrorEvent).error ?? new Error(t('record.recorderFailed'))))
    })
    this.error.catch(() => undefined)
    // Chunks are appended in order (a fragmented MP4 only grows).
    recorder.addEventListener('dataavailable', (e) => {
      const blob = e.data
      if (!blob.size) return
      this.writes = this.writes.then(async () => {
        const data = new Uint8Array(await blob.arrayBuffer())
        await api().file.write(this.file, this.position, data)
        this.position += data.byteLength
      })
    })
  }

  static async start(opts: RecordOptions): Promise<Recording> {
    const { preset } = opts
    const k = Math.min(1, opts.viewScale)
    // Pixels per CSS pixel the video can have. The capture renders the page as shown on screen (`k` of
    // its CSS size) at up to 2×, in steps of 0.25; the page view is sized so a step gives the video
    // size exactly (see `captureFriendlyScale` in the main process).
    const density = captureDensity(preset, k)
    const scale = Math.min(MAX_CAPTURE_SCALE, Math.ceil((density / k) * 4 - 0.01) / 4)
    const capture = { width: Math.round(preset.width * k * scale), height: Math.round(preset.height * k * scale) }
    const mime = mimeType(opts.audio)
    if (!mime) throw new Error(t('record.noH264'))
    api().browser.lock(true)
    const target = await api().takes.begin()
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: capture.width, max: capture.width },
          height: { ideal: capture.height, max: capture.height },
          frameRate: { ideal: opts.fps, max: opts.fps },
        },
        audio: opts.audio,
      })
      const video = stream.getVideoTracks()[0]
      if (!video) throw new Error(t('record.noVideo'))
      const settled = await settle(video, capture.width, 2000)
      console.info(`[recorder] capture ${settled} wide (asked ${capture.width}×${capture.height}), ${mime}`)
      // Bitrate for screen content: about 0.16 bit per pixel per frame (≈ 20 Mb/s at 1080p60).
      const bps = Math.min(120_000_000, Math.round(capture.width * capture.height * opts.fps * 0.16))
      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: bps,
        audioBitsPerSecond: 192_000,
        // A keyframe every second keeps seeking in the editor quick.
        videoKeyFrameIntervalDuration: 1000,
      } as MediaRecorderOptions)
      const rec = new Recording(target.id, target.file, stream, recorder, opts)
      await new Promise<void>((resolve, reject) => {
        recorder.addEventListener('start', () => resolve(), { once: true })
        recorder.addEventListener('error', (e) => reject((e as ErrorEvent).error ?? new Error(t('record.recorderFailed'))), { once: true })
        // Frames are recorded from the call on; the `start` event comes later (encoder set-up).
        rec.startedAt = performance.timeOrigin + performance.now()
        recorder.start(1000)
      })
      return rec
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      await api().file.abort(target.file)
      await api().takes.discard(target.id)
      api().browser.lock(false)
      throw e
    }
  }

  async stop(): Promise<Take> {
    if (this.stopped) throw new Error('already stopped')
    this.stopped = true
    this.offInput()
    try {
      await new Promise<void>((resolve) => {
        this.recorder.addEventListener('stop', () => resolve(), { once: true })
        this.recorder.stop()
      })
      await this.writes
    } finally {
      this.stream.getTracks().forEach((t) => t.stop())
      await api().file.close(this.file)
      api().browser.lock(false)
    }
    await remux(this.takeId)
    const { duration, poster, width, height, hasAudio } = await probe(`media://take/${this.takeId}/video.mp4`)
    // Keep the last position before the start: the cursor is somewhere from the first frame on.
    const rel = this.events.map((e) => ({ ...e, t: (e.t - this.startedAt) / 1000 }))
    const before = rel.filter((e) => e.t < 0 && (e.type === 'move' || e.type === 'cursor'))
    const lastMove = before.filter((e) => e.type === 'move').at(-1)
    const lastKind = before.filter((e) => e.type === 'cursor').at(-1)
    const atStart: InputEvent[] = [lastMove, lastKind].flatMap((e) => (e ? [{ ...e, t: 0 }] : []))
    const events = [...atStart, ...rel.filter((e) => e.t >= 0 && e.t <= duration + 0.5)]
    const createdAt = Date.now()
    return api().takes.finish(
      this.takeId,
      {
        name: defaultName(this.opts.title, createdAt),
        createdAt,
        url: this.opts.url,
        title: this.opts.title,
        preset: this.opts.preset,
        width,
        height,
        fps: this.opts.fps,
        duration,
        hasAudio,
      },
      events,
      poster,
    )
  }

  async cancel() {
    if (this.stopped) return
    this.stopped = true
    this.offInput()
    if (this.recorder.state !== 'inactive') this.recorder.stop()
    this.stream.getTracks().forEach((t) => t.stop())
    await this.writes.catch(() => undefined)
    api().browser.lock(false)
    await api().file.abort(this.file)
    await api().takes.discard(this.takeId)
  }
}

/** `raw.mp4` (fragmented, from `MediaRecorder`) → `video.mp4` (plain MP4, same packets), then drops the raw file. */
async function remux(takeId: string) {
  const file = await api().takes.openVideo(takeId)
  const input = new Input({ source: new UrlSource(`media://take/${takeId}/raw.mp4`), formats: ALL_FORMATS })
  try {
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write: (c) => api().file.write(file, c.position, c.data) }), { chunked: true, chunkSize: 8 * 1024 * 1024 }),
    })
    const conversion = await Conversion.init({ input, output })
    if (!conversion.isValid) throw new Error(t('record.remuxFailed', { reason: conversion.discardedTracks.map((d) => d.reason).join(', ') }))
    await conversion.execute()
    await api().file.close(file)
  } catch (e) {
    await api().file.abort(file)
    throw e
  } finally {
    input.dispose()
  }
  await api().takes.removeRaw(takeId)
}

function defaultName(title: string, at: number): string {
  const d = new Date(at)
  const when = d.toLocaleString(getLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return `${title.trim() || t('record.defaultName')} — ${when}`
}

/** Duration, size and sound of a finished recording, and a JPEG of one of its first frames. */
async function probe(url: string): Promise<{ duration: number; poster: Uint8Array | null; width: number; height: number; hasAudio: boolean }> {
  const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS })
  try {
    const [duration, track, audio] = await Promise.all([input.computeDuration(), input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()])
    let poster: Uint8Array | null = null
    if (track) {
      const sink = new CanvasSink(track, { width: 640, fit: 'contain', poolSize: 1 })
      const frame = await sink.getCanvas(Math.min(1, duration / 2))
      if (frame) {
        const blob = await canvasBlob(frame.canvas)
        poster = blob ? new Uint8Array(await blob.arrayBuffer()) : null
      }
    }
    return { duration, poster, width: track?.displayWidth ?? 0, height: track?.displayHeight ?? 0, hasAudio: !!audio }
  } finally {
    input.dispose()
  }
}

function canvasBlob(c: HTMLCanvasElement | OffscreenCanvas): Promise<Blob | null> {
  if (c instanceof OffscreenCanvas) return c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.85))
}
