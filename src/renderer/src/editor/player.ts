import { useSyncExternalStore } from 'react'
import { audioTracks, blendAt, blendInto, clipAt, clipEnd, pictureAt, slotsOf, sourceTimeAt, totalDuration, type Clip, type Project, type Track } from './model'
import { applyLook, PLAIN, transitionLook, type Look } from './transitions'

/** Browsers accept playback rates in about this range. */
const MIN_RATE = 0.0625
const MAX_RATE = 16
/** Media elements further than this from where they should be are re-seeked while playing. */
const DRIFT_S = 0.3
/** The element of the next clip is put in place this long before it shows. */
const PREPARE_S = 1.5

const pictureKey = (mediaId: string, slot: number) => `${mediaId}:${slot}`
const soundKey = (trackId: string, mediaId: string, slot: number) => `${trackId}:${mediaId}:${slot}`

export interface Range {
  start: number
  end: number
}

/**
 * Plays the edited timeline live, without rendering anything. A master clock gives the output time;
 * on every animation frame each media element is told where to be:
 *
 * - **picture**: one muted `<video>` per source video; the top visible layer with a clip at the
 *   current time shows (`mediaId`), at the clip's speed; nothing (black) between clips. During a
 *   transition both clips show, styled by `transitionLook` (a second element per video, `slot` 1,
 *   when both are parts of the same video);
 * - **sound**: one `<audio>` per audio track and source video (and slot), playing the clip of that
 *   track under the playhead at its speed and volume, two of them crossfading in a transition.
 *
 * While the shown video plays smoothly the clock follows it (no stutter); elements that drift are
 * re-seeked. Imperative on purpose: React components subscribe with `usePlayerTime` and friends,
 * which only re-render what shows the changing value.
 */
export class TimelinePlayer {
  /** Keyed `${mediaId}:${slot}`. */
  /** `<video>` of each source video, `<img>` of each picture. */
  private pictures = new Map<string, HTMLVideoElement | HTMLImageElement>()
  /** Keyed `${trackId}:${mediaId}:${slot}`. */
  private sounds = new Map<string, HTMLAudioElement>()
  /** Behind the pictures (white in a fade through white). */
  private backdrop: HTMLElement | null = null
  private project: Project
  private total: number
  private raf = 0
  private listeners = new Set<() => void>()
  private state = { playing: false, mediaId: '', time: 0 }
  /** While playing: output time `at` was reached at `performance.now() = since`. */
  private clock: { at: number; since: number } | null = null
  /** Playback loops inside this part of the timeline (GIF tool). */
  private loop: Range | null = null
  private userMuted = false

  constructor(project: Project) {
    this.project = project
    this.total = totalDuration(project)
    this.state.mediaId = pictureAt(project, 0)?.clip.mediaId ?? ''
  }

  // --- Subscriptions -----------------------------------------------------------------------------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private emit(patch: Partial<TimelinePlayer['state']>) {
    const next = { ...this.state, ...patch }
    if (next.playing === this.state.playing && next.mediaId === this.state.mediaId && next.time === this.state.time) return
    this.state = next
    for (const fn of this.listeners) fn()
  }
  get time() {
    return this.state.time
  }
  get playing() {
    return this.state.playing
  }
  /** Video shown now (`''` = black). */
  get mediaId() {
    return this.state.mediaId
  }
  get duration() {
    return this.total
  }

  // --- Wiring ------------------------------------------------------------------------------------
  private refs = new Map<string, (el: HTMLElement | null) => () => void>()

  /** Stable ref callback for the picture `<video>` of a source (a new one per render would re-seek). */
  videoRef(mediaId: string, slot: number) {
    const key = pictureKey(mediaId, slot)
    return this.ref(`v:${key}`, (el) => this.attach(this.pictures, key, el as HTMLVideoElement | null))
  }

  /** Stable ref callback for the `<img>` of a picture source (shown, never played). */
  imageRef(mediaId: string, slot: number) {
    const key = pictureKey(mediaId, slot)
    return this.ref(`i:${key}`, (el) => this.attach(this.pictures, key, el as HTMLImageElement | null))
  }

  /** Stable ref callback for the `<audio>` of a source on an audio track. */
  audioRef(trackId: string, mediaId: string, slot: number) {
    const key = soundKey(trackId, mediaId, slot)
    return this.ref(`a:${key}`, (el) => this.attach(this.sounds, key, el as HTMLAudioElement | null))
  }

  private setBackdrop = (el: HTMLElement | null) => {
    this.backdrop = el
  }

  /** Stable ref callback for the element behind the pictures. */
  backdropRef() {
    return this.setBackdrop
  }

  private ref(key: string, attach: (el: HTMLElement | null) => void) {
    let fn = this.refs.get(key)
    if (!fn) {
      fn = (el) => {
        attach(el)
        return () => attach(null)
      }
      this.refs.set(key, fn)
    }
    return fn
  }

  private attach<T extends HTMLElement>(map: Map<string, T>, key: string, el: T | null) {
    if (el) {
      if (map.get(key) === el) return
      map.set(key, el)
      this.sync(true)
    } else {
      const old = map.get(key)
      if (old instanceof HTMLMediaElement) old.pause()
      map.delete(key)
    }
  }

  /** Every playing element (pictures that are videos, and sounds). */
  private media(): HTMLMediaElement[] {
    return [...this.pictures.values(), ...this.sounds.values()].filter((el): el is HTMLMediaElement => el instanceof HTMLMediaElement)
  }

  /** The project changed (an edit): keep the output position. */
  setProject(p: Project) {
    if (p === this.project) return
    this.project = p
    this.total = totalDuration(p)
    this.seek(this.state.time)
  }

  setLoop(range: Range | null) {
    this.loop = range
    if (range && (this.state.time < range.start || this.state.time > range.end)) this.seek(range.start)
  }

  setUserMuted(muted: boolean) {
    this.userMuted = muted
    this.sync(false)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    for (const el of this.media()) el.pause()
    this.listeners.clear()
  }

  // --- Transport ---------------------------------------------------------------------------------
  play() {
    const end = this.loop?.end ?? this.total
    if (this.state.time >= end - 0.03) this.seek(this.loop?.start ?? 0)
    this.clock = { at: this.state.time, since: performance.now() }
    this.emit({ playing: true })
    this.sync(true)
    cancelAnimationFrame(this.raf)
    this.raf = requestAnimationFrame(this.tick)
  }

  pause() {
    cancelAnimationFrame(this.raf)
    this.clock = null
    this.emit({ playing: false })
    for (const el of this.media()) el.pause()
  }

  toggle() {
    if (this.state.playing) this.pause()
    else this.play()
  }

  /** Jumps to output time `t`. */
  seek(t: number) {
    const time = Math.min(Math.max(0, t), this.total)
    if (this.clock) this.clock = { at: time, since: performance.now() }
    this.emit({ time })
    this.sync(true)
  }

  /** Steps by about one frame. */
  step(frames: number) {
    this.pause()
    this.seek(this.state.time + frames / 30)
  }

  private tick = () => {
    if (!this.clock) return
    let time = this.clock.at + (performance.now() - this.clock.since) / 1000
    // Follow the video on screen while it plays fine: the picture never stutters (not in a transition,
    // where the clock leads both clips).
    const shown = pictureAt(this.project, this.state.time)
    const el = shown && !blendAt(shown.track, this.state.time) && this.pictures.get(pictureKey(shown.clip.mediaId, slotsOf(shown.track).get(shown.clip.id) ?? 0))
    if (shown && el instanceof HTMLVideoElement && !el.paused && !el.seeking && el.readyState >= 3) {
      const t = shown.clip.at + (el.currentTime - shown.clip.start) / shown.clip.speed
      if (Math.abs(t - time) < DRIFT_S && t >= shown.clip.at) {
        time = t
        this.clock = { at: t, since: performance.now() }
      }
    }
    const end = this.loop?.end ?? this.total
    if (time >= end) {
      if (this.loop) {
        this.seek(this.loop.start)
      } else {
        this.emit({ time: this.total })
        this.pause()
        return
      }
    } else {
      this.emit({ time })
      this.sync(false)
    }
    this.raf = requestAnimationFrame(this.tick)
  }

  /**
   * Puts every element where it belongs at the current time. `exact`: seek precisely (after a
   * seek/edit), otherwise only when drifting.
   */
  private sync(exact: boolean) {
    const time = this.state.time
    const playing = this.state.playing

    // Picture: the top layer's clip, or both clips of its transition.
    const shown = pictureAt(this.project, time)
    const pictures = new Map<string, { clip: Clip; look: Look }>()
    let backdrop = ''
    let main = shown?.clip
    if (shown) {
      const slots = slotsOf(shown.track)
      const key = (c: Clip) => pictureKey(c.mediaId, slots.get(c.id) ?? 0)
      const blend = blendAt(shown.track, time)
      if (blend) {
        const p = (time - blend.start) / (blend.end - blend.start)
        const look = transitionLook(blend.kind, p)
        pictures.set(key(blend.from), { clip: blend.from, look: look.from })
        pictures.set(key(blend.to), { clip: blend.to, look: look.to })
        backdrop = look.backdrop
        main = p < 0.5 ? blend.from : blend.to
      } else {
        pictures.set(key(shown.clip), { clip: shown.clip, look: PLAIN })
      }
    }
    this.emit({ mediaId: main?.mediaId ?? '' })
    if (this.backdrop) this.backdrop.style.background = backdrop
    const next = shown ? this.upcoming(shown.track, time) : null
    for (const [key, el] of this.pictures) {
      const want = pictures.get(key)
      applyLook(el, want?.look ?? null)
      // A picture only shows; a video plays.
      if (!(el instanceof HTMLVideoElement)) continue
      el.muted = true
      if (want) this.drive(el, want.clip, time, playing, exact)
      else {
        if (!el.paused) el.pause()
        // Ready on the next clip's first frame.
        if (next?.key === key) this.cue(el, next.clip, next.at)
      }
    }

    // Sound: the clip under the playhead on each track, two of them crossfading in a transition.
    const sounds = new Map<string, { clip: Clip; gain: number }>()
    for (const track of audioTracks(this.project)) {
      if (track.muted) continue
      const slots = slotsOf(track)
      const key = (c: Clip) => soundKey(track.id, c.mediaId, slots.get(c.id) ?? 0)
      const blend = blendAt(track, time)
      if (blend) {
        // Equal power, like the export.
        const a = ((time - blend.start) / (blend.end - blend.start)) * (Math.PI / 2)
        sounds.set(key(blend.from), { clip: blend.from, gain: Math.cos(a) })
        sounds.set(key(blend.to), { clip: blend.to, gain: Math.sin(a) })
      } else {
        const clip = clipAt(track, time)
        if (clip) sounds.set(key(clip), { clip, gain: 1 })
      }
    }
    for (const [key, el] of this.sounds) {
      const want = sounds.get(key)
      if (want) {
        el.muted = this.userMuted
        el.volume = Math.min(1, Math.max(0, want.clip.volume * want.gain))
        this.drive(el, want.clip, time, playing, exact)
      } else if (!el.paused) el.pause()
    }
  }

  /** The next clip to show on `track` after `time` (soon), and when it starts showing. */
  private upcoming(track: Track, time: number): { clip: Clip; at: number; key: string } | null {
    for (const c of track.clips) {
      if (clipEnd(c) <= time) continue
      const at = blendInto(track, c)?.start ?? c.at
      if (at <= time) continue
      if (at - time > PREPARE_S) return null
      return { clip: c, at, key: pictureKey(c.mediaId, slotsOf(track).get(c.id) ?? 0) }
    }
    return null
  }

  /** Puts a paused element where `clip` will be at output time `t`. */
  private cue(el: HTMLMediaElement, clip: Clip, t: number) {
    const want = this.clampToMedia(el, sourceTimeAt(clip, t))
    if (!el.seeking && Math.abs(el.currentTime - want) > 0.05) el.currentTime = want
  }

  private clampToMedia(el: HTMLMediaElement, v: number) {
    return Math.min(Math.max(0, v), Number.isFinite(el.duration) ? el.duration : Infinity)
  }

  /** Makes `el` show/play `clip` at output time `t` (past its edges in a transition). */
  private drive(el: HTMLMediaElement, clip: Clip, t: number, playing: boolean, exact: boolean) {
    const at = sourceTimeAt(clip, t)
    const want = this.clampToMedia(el, at)
    // Before the start or after the end of the video: its first/last frame holds (silence for sound).
    const held = at < 0 || (Number.isFinite(el.duration) && at > el.duration - 0.05)
    const rate = Math.min(MAX_RATE, Math.max(MIN_RATE, clip.speed))
    try {
      if (el.playbackRate !== rate) el.playbackRate = rate
    } catch {
      /* rate not supported by this browser: plays at the closest it accepts */
    }
    el.preservesPitch = true
    const off = Math.abs(el.currentTime - want)
    if (playing && !held) {
      if (el.paused) {
        if (off > 0.05) el.currentTime = want
        el.play().catch(() => {
          /* autoplay refused or no data yet: the clock goes on, the element catches up */
        })
      } else if (off > DRIFT_S || (exact && off > 0.05)) {
        el.currentTime = want
      }
    } else {
      if (!el.paused) el.pause()
      if (off > 0.01) el.currentTime = want
    }
  }
}

export function usePlayerTime(p: TimelinePlayer): number {
  return useSyncExternalStore(p.subscribe, () => p.time)
}

export function usePlaying(p: TimelinePlayer): boolean {
  return useSyncExternalStore(p.subscribe, () => p.playing)
}

export function useActiveMedia(p: TimelinePlayer): string {
  return useSyncExternalStore(p.subscribe, () => p.mediaId)
}
