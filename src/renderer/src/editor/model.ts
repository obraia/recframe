import { DEFAULT_CURSOR, type CursorStyle } from './cursor'
import { IMAGE_CLIP_S, type Media, type VideoRect, type VideoTransitionKind } from './types'
import { maxCrop, type Crop, type Size } from '@/photo/model'

/**
 * Video edit model (pure functions, no React). Rendered by `render.ts` (export) and `player.ts` (preview):
 *
 * - **tracks**: video tracks are layers (the one on top covers the ones below where it has a clip;
 *   where no layer has one the result is black), audio tracks are mixed together. In
 *   `project.tracks` the video layers come first, top layer first, then the audio tracks.
 * - each track holds **clips** at absolute positions (`at`, output seconds, never overlapping);
 *   each clip is `[start, end)` (source seconds) of a video with its own speed (and volume, for
 *   sound). Empty space is black/transparent/silent.
 * - a video added to the project gets its picture on a video track and its sound on an audio track,
 *   **linked** (same `link`): splitting, trimming, moving, speed and deleting act on both, so they stay
 *   in sync until unlinked.
 * - a clip that starts right where the previous one of its track ends may have a **transition** from
 *   it, centered on the cut: nothing moves, half of it plays over each clip (each reaching past its
 *   trimmed part into its video for the other half). Linked sound crossfades along.
 * - a **frame** transform for the whole result: quarter turns, mirror, crop (normalized to the turned
 *   frame, so it survives clips of another size).
 *
 * "Output time" is a position on the edited timeline; "source time" a position in one video.
 */

export type { Size }

/** Shortest clip the editor creates (the exporter needs a few frames). */
export const MIN_CLIP = 0.1
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8, 16] as const
export const MAX_TRACKS = 8
export const MAX_VOLUME = 2
export const DEFAULT_TRANSITION = 0.5
/** Longest transition the editor offers (the exporter accepts more). */
export const MAX_TRANSITION = 2
/** Shorter ones (once fitted between their clips) are plain cuts in the preview and the export. */
const MIN_TRANSITION = 0.04
/** Clips closer than this are back to back: a cut, not a gap (the export drops smaller gaps). */
const TOUCH = 0.01

/** A video used by the project. */
export interface Source {
  media: Media
  /** Seconds. */
  duration: number
  /** Displayed size (rotation metadata applied). */
  size: Size
}

export type TrackKind = 'video' | 'audio'
export type TransitionKind = VideoTransitionKind

export interface Transition {
  kind: TransitionKind
  /** Seconds, centered on the cut. */
  duration: number
}

export interface Clip {
  id: string
  mediaId: string
  /** Source seconds. */
  start: number
  end: number
  speed: number
  /** Output time where the clip starts. */
  at: number
  /** Sound level (audio tracks), 0..MAX_VOLUME. */
  volume: number
  /** Clips with the same link are edited together (a video's picture and sound). */
  link: string | null
  /** From the previous clip of the track; only in effect when that one ends where this one starts. */
  transition: Transition | null
}

export interface Track {
  id: string
  kind: TrackKind
  /** Sorted by `at`, never overlapping. */
  clips: Clip[]
  /** Audio: left out of the mix. Video: layer hidden. */
  muted: boolean
}

export interface Frame {
  /** Quarter turns counter-clockwise, 0..3. */
  rot: number
  /** Mirror (after the turns). */
  flip: boolean
  /** Normalized crop of the turned frame; `null` = the whole frame. */
  crop: VideoRect | null
  /** Ratio (w/h) the crop keeps when resized; `null` = free. */
  aspect: number | null
}

export interface Project {
  /** Video layers (top first), then audio tracks. */
  tracks: Track[]
  frame: Frame
  /** How the recorded cursor and clicks are drawn over the picture. */
  cursor: CursorStyle
}

export type Sources = Record<string, Source>

let seq = 0
const newId = (prefix: string) => `${prefix}-${++seq}`

export function sourceOf(media: Media): Source {
  return {
    media,
    duration: Math.max(0, (media.duration_ms ?? 0) / 1000),
    size: { w: media.width ?? 0, h: media.height ?? 0 },
  }
}

export const NO_FRAME: Frame = { rot: 0, flip: false, crop: null, aspect: null }

const newTrack = (kind: TrackKind, clips: Clip[] = []): Track => ({ id: newId(kind), kind, clips, muted: false })

/** Length a source gets when added: the whole video or sound, a few seconds of a picture. */
export function addedLength(s: Source): number {
  return s.media.kind === 'image' ? Math.min(IMAGE_CLIP_S, s.duration) : s.duration
}

/**
 * Clips of a whole source at `at`: picture (videos, pictures) and sound (videos with sound, sounds),
 * linked when it has both.
 */
function clipsOf(s: Source, at: number): { video: Clip | null; audio: Clip | null } {
  const { hasVideo, hasAudio } = s.media
  const link = hasVideo && hasAudio ? newId('link') : null
  const base = { mediaId: s.media.id, start: 0, end: addedLength(s), speed: 1, at, volume: 1, link, transition: null }
  return { video: hasVideo ? { ...base, id: newId('clip') } : null, audio: hasAudio ? { ...base, id: newId('clip') } : null }
}

/** The videos one after the other: picture on a video track, sound on an audio track (linked). */
export function initialProject(sources: Source[]): Project {
  const video = newTrack('video')
  const audio = newTrack('audio')
  let at = 0
  for (const s of sources) {
    const c = clipsOf(s, at)
    if (c.video) video.clips.push(c.video)
    if (c.audio) audio.clips.push(c.audio)
    at += addedLength(s)
  }
  return { tracks: [video, audio], frame: NO_FRAME, cursor: DEFAULT_CURSOR }
}

/**
 * A project read from a file: missing settings get their defaults, and new clips, tracks and links
 * get ids the project does not use yet.
 */
export function restoreProject(raw: unknown): Project {
  const p = raw as Partial<Project> | null
  if (!p || !Array.isArray(p.tracks) || !p.tracks.some((t) => t.kind === 'video')) throw new Error('invalid project')
  const project: Project = { tracks: p.tracks, frame: { ...NO_FRAME, ...p.frame }, cursor: { ...DEFAULT_CURSOR, ...p.cursor } }
  const ids = project.tracks.flatMap((t) => [t.id, ...t.clips.flatMap((c) => [c.id, c.link ?? ''])])
  for (const id of ids) seq = Math.max(seq, Number(/-(\d+)$/.exec(id)?.[1] ?? 0))
  return project
}

// --- Queries -------------------------------------------------------------------------------------------

/** Length of a clip in the output. */
export const clipLength = (c: Pick<Clip, 'start' | 'end' | 'speed'>) => (c.end - c.start) / c.speed
export const clipEnd = (c: Clip) => c.at + clipLength(c)
export const trackEnd = (t: Track) => t.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0)

export function totalDuration(p: Project): number {
  return p.tracks.reduce((m, t) => Math.max(m, trackEnd(t)), 0)
}

export const videoTracks = (p: Project) => p.tracks.filter((t) => t.kind === 'video')
export const audioTracks = (p: Project) => p.tracks.filter((t) => t.kind === 'audio')
/** The bottom video layer (its first clip sets the canvas, its gaps are black). */
export const baseTrack = (p: Project): Track | undefined => videoTracks(p).at(-1)

export const allClips = (p: Project) => p.tracks.flatMap((t) => t.clips)

export function findClip(p: Project, id: string): { track: Track; clip: Clip } | null {
  for (const track of p.tracks) {
    const clip = track.clips.find((c) => c.id === id)
    if (clip) return { track, clip }
  }
  return null
}

/** The clip and the ones linked to it. */
export function groupOf(p: Project, id: string): Clip[] {
  const c = findClip(p, id)?.clip
  if (!c) return []
  return c.link ? allClips(p).filter((x) => x.link === c.link) : [c]
}

/** The clip of `track` playing at output time `t`. */
export function clipAt(track: Track, t: number): Clip | null {
  return track.clips.find((c) => t >= c.at - 1e-9 && t < clipEnd(c) - 1e-9) ?? null
}

/** Source time of output time `t` in clip `c`. */
export const sourceTime = (c: Clip, t: number) => Math.min(c.end, Math.max(c.start, c.start + (t - c.at) * c.speed))
/** Source time of output time `t` in clip `c`, also past its edges (the other side of a transition). */
export const sourceTimeAt = (c: Clip, t: number) => c.start + (t - c.at) * c.speed

/** The clip of `track` that ends where `c` starts (a cut between them). */
export function clipBefore(track: Track, c: Clip): Clip | null {
  const prev = track.clips[track.clips.findIndex((x) => x.id === c.id) - 1]
  return prev && Math.abs(c.at - clipEnd(prev)) < TOUCH ? prev : null
}

/** The clip of `track` that starts where `c` ends. */
export function clipAfter(track: Track, c: Clip): Clip | null {
  const next = track.clips[track.clips.findIndex((x) => x.id === c.id) + 1]
  return next && Math.abs(next.at - clipEnd(c)) < TOUCH ? next : null
}

/** A transition in effect: `to` replaces `from` between output times `start` and `end`. */
export interface Blend {
  from: Clip
  to: Clip
  kind: TransitionKind
  start: number
  end: number
}

/** The transition into `to`, fitted like the export does (at most as long as either clip). */
export function blendInto(track: Track, to: Clip): Blend | null {
  const from = to.transition && clipBefore(track, to)
  if (!from || !to.transition) return null
  const d = Math.min(to.transition.duration, clipLength(from), clipLength(to))
  return d < MIN_TRANSITION ? null : { from, to, kind: to.transition.kind, start: to.at - d / 2, end: to.at + d / 2 }
}

export const blendsOf = (track: Track) => track.clips.flatMap((c) => blendInto(track, c) ?? [])

/** The transition playing on `track` at output time `t`. */
export function blendAt(track: Track, t: number): Blend | null {
  for (const c of track.clips) {
    if (!c.transition || c.at - c.transition.duration / 2 > t || clipEnd(c) < t) continue
    const b = blendInto(track, c)
    if (b && t >= b.start && t < b.end) return b
  }
  return null
}

/**
 * Which of two media elements plays each clip in the preview: the two sides of a transition between
 * parts of the same video play at the same time.
 */
export function slotsOf(track: Track): Map<string, number> {
  const slots = new Map<string, number>()
  for (const c of track.clips) {
    const b = blendInto(track, c)
    slots.set(c.id, b && b.from.mediaId === c.mediaId ? 1 - (slots.get(b.from.id) ?? 0) : 0)
  }
  return slots
}

/** The media elements the preview needs for `tracks`: one per video (two for such a transition). */
export function playersOf(tracks: Track[]): { mediaId: string; slot: number }[] {
  const seen = new Map<string, { mediaId: string; slot: number }>()
  for (const t of tracks) {
    const slots = slotsOf(t)
    for (const c of t.clips) {
      const slot = slots.get(c.id) ?? 0
      seen.set(`${c.mediaId}:${slot}`, { mediaId: c.mediaId, slot })
    }
  }
  return [...seen.values()]
}

/** The picture shown at output time `t`: the top visible layer with a clip there. */
export function pictureAt(p: Project, t: number): { track: Track; clip: Clip } | null {
  for (const track of videoTracks(p)) {
    if (track.muted) continue
    const clip = clipAt(track, t)
    if (clip) return { track, clip }
  }
  return null
}

/** Distinct videos of the project, in order of first use. */
export function usedSources(p: Project, kind?: TrackKind): string[] {
  return [...new Set(p.tracks.filter((t) => !kind || t.kind === kind).flatMap((t) => t.clips.map((c) => c.mediaId)))]
}

/** The video the result is named after (and saved next to): the first clip of the base layer. */
export function primaryMedia(p: Project, sources: Sources): Media | undefined {
  const c = baseTrack(p)?.clips[0] ?? allClips(p)[0]
  return c ? sources[c.mediaId]?.media : undefined
}

export const isSilent = (p: Project) => audioTracks(p).every((t) => t.muted || !t.clips.length)

/** Nothing changed: one whole video, picture and sound, as it is. */
export function isPristine(p: Project, sources: Sources): boolean {
  const [v, a] = [videoTracks(p), audioTracks(p)]
  if (v.length !== 1 || a.length !== 1 || !isNoFrame(p.frame) || JSON.stringify(p.cursor) !== JSON.stringify(DEFAULT_CURSOR)) return false
  const [vc, ac] = [v[0]!.clips, a[0]!.clips]
  if (vc.length !== 1 || v[0]!.muted || a[0]!.muted) return false
  const c = vc[0]!
  const sound = !!sources[c.mediaId]?.media.hasAudio
  if (ac.length !== (sound ? 1 : 0)) return false
  const d = sources[c.mediaId]?.duration ?? c.end
  const whole = (x: Clip) => x.mediaId === c.mediaId && x.at < 0.001 && x.start < 0.01 && Math.abs(x.end - d) < 0.01 && x.speed === 1
  return whole(c) && (!sound || (whole(ac[0]!) && ac[0]!.volume === 1))
}

export const isNoFrame = (f: Frame) => f.rot === 0 && !f.flip && !f.crop

/** The base layer has empty space (black) between or before its clips. */
export function hasGaps(p: Project): boolean {
  let end = 0
  for (const c of baseTrack(p)?.clips ?? []) {
    if (c.at - end > 0.001) return true
    end = clipEnd(c)
  }
  return false
}

// --- Editing ---------------------------------------------------------------------------------------------

/** Replaces the clips of every track with `f(track)` (kept sorted). */
function mapTracks(p: Project, f: (t: Track) => Clip[]): Project {
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [...f(t)].sort((a, b) => a.at - b.at) })) }
}

/**
 * Puts `c` in `clips` at (about) `c.at`: never over a clip that starts before it (it lands after it),
 * pushing the clips after it along when they overlap.
 */
function place(clips: Clip[], c: Clip): Clip[] {
  const others = clips.filter((x) => x.id !== c.id).sort((a, b) => a.at - b.at)
  let at = Math.max(0, c.at)
  for (const o of others) if (o.at <= at + 1e-9 && clipEnd(o) > at + 1e-9) at = clipEnd(o)
  const placed = { ...c, at }
  const out: Clip[] = [placed]
  let cursor = clipEnd(placed)
  for (const o of others) {
    if (o.at < at) out.push(o)
    else {
      const next = { ...o, at: Math.max(o.at, cursor) }
      out.push(next)
      cursor = clipEnd(next)
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Clips after `c` that overlap it move right (after a clip got longer). */
function settle(clips: Clip[]): Clip[] {
  const out = [...clips].sort((a, b) => a.at - b.at)
  for (let i = 1; i < out.length; i++) {
    const end = clipEnd(out[i - 1]!)
    if (out[i]!.at < end - 1e-9) out[i] = { ...out[i]!, at: end }
  }
  return out
}

/**
 * Keeps linked clips together: when one of them could not go where the others went (it stopped
 * against a clip, or was pushed by one), the whole group moves to the latest of their positions.
 * Clips only ever move right here, so this settles quickly.
 */
function syncLinks(p: Project): Project {
  let out = p
  for (let round = 0; round < 50; round++) {
    out = mapTracks(out, (t) => settle(t.clips))
    const latest = new Map<string, number>()
    for (const c of allClips(out)) if (c.link) latest.set(c.link, Math.max(latest.get(c.link) ?? 0, c.at))
    let moved = false
    out = mapTracks(out, (t) =>
      t.clips.map((c) => {
        const at = c.link ? latest.get(c.link) : undefined
        if (at === undefined || at - c.at < 1e-6) return c
        moved = true
        return { ...c, at }
      }),
    )
    if (!moved) break
  }
  return out
}

/** Applies `patch(clip)` to the clip and its linked clips, then settles every track. */
function editGroup(p: Project, id: string, patch: (c: Clip) => Partial<Clip>): Project {
  const ids = new Set(groupOf(p, id).map((c) => c.id))
  return syncLinks(mapTracks(p, (t) => t.clips.map((c) => (ids.has(c.id) ? { ...c, ...patch(c) } : c))))
}

/** Splits the clip (and its linked clips) at output time `t`. `null` when not inside or too close to an edge. */
export function splitAt(p: Project, id: string, t: number): Project | null {
  const group = groupOf(p, id)
  const main = group.find((c) => c.id === id)
  if (!main || t <= main.at + MIN_CLIP / main.speed || t >= clipEnd(main) - MIN_CLIP / main.speed) return null
  const link = main.link ? newId('link') : null
  const parts = new Map<string, Clip>()
  for (const c of group) {
    if (t <= c.at || t >= clipEnd(c)) continue
    const s = sourceTime(c, t)
    parts.set(c.id, { ...c, id: newId('clip'), start: s, at: t, link, transition: null })
  }
  const ids = new Set(parts.keys())
  return mapTracks(p, (tr) =>
    tr.clips.flatMap((c) => {
      const second = parts.get(c.id)
      return ids.has(c.id) && second ? [{ ...c, end: second.start }, second] : [c]
    }),
  )
}

/** Deletes the clip (and its linked clips); what came after them on their tracks moves back. */
export function removeClip(p: Project, id: string): Project {
  const group = groupOf(p, id)
  const ids = new Set(group.map((c) => c.id))
  const remaining = allClips(p).filter((c) => !ids.has(c.id))
  // Keep something to edit: never delete the last clip of the base layer.
  const base = baseTrack(p)
  if (!remaining.length || (base && base.clips.every((c) => ids.has(c.id)))) return p
  return mapTracks(p, (t) => {
    const gone = t.clips.filter((c) => ids.has(c.id))
    return t.clips
      .filter((c) => !ids.has(c.id))
      .map((c) => {
        const shift = gone.filter((g) => clipEnd(g) <= c.at + 1e-9).reduce((s, g) => s + clipLength(g), 0)
        return shift ? { ...c, at: c.at - shift } : c
      })
  })
}

/**
 * Moves a clip (and its linked clips, by the same amount) to output time `at`; `trackId` moves the
 * clip itself to another track of the same kind. Never overlaps a clip before it; pushes the ones after.
 */
export function moveClip(p: Project, id: string, at: number, trackId?: string): Project {
  const found = findClip(p, id)
  if (!found) return p
  const target = trackId ? p.tracks.find((t) => t.id === trackId && t.kind === found.track.kind) : found.track
  if (!target) return p
  // Where the dragged clip lands decides the shift of its linked clips.
  const landed = place(target.clips, { ...found.clip, at })
  const actual = landed.find((c) => c.id === id)?.at ?? at
  const delta = actual - found.clip.at
  const others = new Map(groupOf(p, id).filter((c) => c.id !== id).map((c) => [c.id, c]))
  // Each linked clip may stop or be pushed on its own track: then they all line up again.
  return syncLinks({
    ...p,
    tracks: p.tracks.map((t) => {
      let clips = t.clips.filter((c) => c.id !== id || t.id === target.id)
      if (t.id === target.id) clips = place(clips, { ...found.clip, at: actual })
      for (const c of t.clips) {
        const linked = others.get(c.id)
        if (linked) clips = place(clips, { ...linked, at: linked.at + delta })
      }
      return { ...t, clips }
    }),
  })
}

/**
 * Moves the start or end of a clip (and its linked clips) to source time `value`. The others stay in
 * place: shortening leaves empty space; the start can't grow over the clip before, the end pushes
 * the clips after.
 */
export function trimClip(p: Project, sources: Sources, id: string, edge: 'start' | 'end', value: number): Project {
  const found = findClip(p, id)
  if (!found) return p
  const c = found.clip
  if (edge === 'start') {
    // Free space before the clip on its track — and on the tracks of its linked clips.
    const roomOf = (clipId: string) => {
      const f = findClip(p, clipId)
      if (!f) return Infinity
      const before = f.track.clips.filter((x) => x.id !== clipId && clipEnd(x) <= f.clip.at + 1e-9)
      return f.clip.at - before.reduce((m, x) => Math.max(m, clipEnd(x)), 0)
    }
    const room = Math.min(...groupOf(p, id).map((x) => roomOf(x.id)))
    const start = Math.min(Math.max(0, c.start - room * c.speed, value), c.end - MIN_CLIP)
    const at = c.at + (start - c.start) / c.speed
    return editGroup(p, id, () => ({ start, at }))
  }
  const duration = sources[c.mediaId]?.duration ?? c.end
  const end = Math.max(Math.min(duration, value), c.start + MIN_CLIP)
  return editGroup(p, id, () => ({ end }))
}

export function setSpeed(p: Project, id: string, speed: number): Project {
  return editGroup(p, id, () => ({ speed }))
}

export function setVolume(p: Project, id: string, volume: number): Project {
  // Volume is a property of sound: a picture clip passes it to its linked sound clips.
  const ids = new Set(groupOf(p, id).filter((c) => findClip(p, c.id)?.track.kind === 'audio').map((c) => c.id))
  return mapTracks(p, (t) => t.clips.map((c) => (ids.has(c.id) ? { ...c, volume } : c)))
}

/** Sets (or removes) the transition into the clip and its linked clips: the sound crossfades along. */
export function setTransition(p: Project, id: string, transition: Transition | null): Project {
  const ids = new Set(groupOf(p, id).map((c) => c.id))
  return mapTracks(p, (t) => t.clips.map((c) => (ids.has(c.id) ? { ...c, transition } : c)))
}

/** The same transition at every cut between pictures (`null`: none anywhere). Returns how many cuts. */
export function setAllTransitions(p: Project, transition: Transition | null): { project: Project; cuts: number } {
  const ids = new Set<string>()
  let cuts = 0
  for (const t of videoTracks(p)) {
    for (const c of t.clips) {
      if (!clipBefore(t, c)) continue
      cuts++
      for (const x of groupOf(p, c.id)) ids.add(x.id)
    }
  }
  if (!transition) for (const c of allClips(p)) if (c.transition) ids.add(c.id)
  return { project: mapTracks(p, (t) => t.clips.map((c) => (ids.has(c.id) ? { ...c, transition } : c))), cuts }
}

/** The clip's picture and sound become independent. */
export function unlink(p: Project, id: string): Project {
  const ids = new Set(groupOf(p, id).map((c) => c.id))
  return mapTracks(p, (t) => t.clips.map((c) => (ids.has(c.id) ? { ...c, link: null } : c)))
}

/** A copy of the clip (and its linked clips) right after it. */
export function duplicateClip(p: Project, id: string): Project {
  const group = groupOf(p, id)
  const main = group.find((c) => c.id === id)
  if (!main) return p
  const link = main.link ? newId('link') : null
  const copies = new Map(group.map((c) => [c.id, { ...c, id: newId('clip'), at: clipEnd(main), link, transition: null }]))
  return syncLinks(
    mapTracks(p, (t) => {
      let clips = t.clips
      for (const c of t.clips) {
        const copy = copies.get(c.id)
        if (copy) clips = place(clips, copy)
      }
      return clips
    }),
  )
}

/**
 * Removes the black of the base layer: its clips back to back from the start, their linked sound
 * along (layers on top keep their place).
 */
export function closeGaps(p: Project): Project {
  let out = p
  let at = 0
  for (const c of baseTrack(p)?.clips ?? []) {
    out = moveClip(out, c.id, at)
    const moved = findClip(out, c.id)?.clip
    at = moved ? clipEnd(moved) : at
  }
  return out
}

/** Appends videos at the end: picture on the base layer, sound on the first audio track (linked). */
export function appendSources(p: Project, sources: Source[]): Project {
  let tracks = p.tracks
  if (!audioTracks(p).length) tracks = [...tracks, newTrack('audio')]
  const base = baseTrack({ ...p, tracks })
  const audio = tracks.find((t) => t.kind === 'audio')
  if (!base || !audio) return p
  let at = Math.max(trackEnd(base), trackEnd(audio))
  const added = new Map<string, Clip[]>([
    [base.id, []],
    [audio.id, []],
  ])
  for (const s of sources) {
    const c = clipsOf(s, at)
    if (c.video) added.get(base.id)!.push(c.video)
    if (c.audio) added.get(audio.id)!.push(c.audio)
    at += addedLength(s)
  }
  return { ...p, tracks: tracks.map((t) => ({ ...t, clips: [...t.clips, ...(added.get(t.id) ?? [])] })) }
}

/**
 * Sources from output time `at` (one after the other): pictures on a new top layer, sound on a new
 * audio track (linked to its picture). Sounds alone only add the audio track.
 */
export function addLayer(p: Project, sources: Source[], at: number): Project {
  const video = newTrack('video')
  const audio = newTrack('audio')
  let t = at
  for (const s of sources) {
    const c = clipsOf(s, t)
    if (c.video) video.clips.push(c.video)
    if (c.audio) audio.clips.push(c.audio)
    t += addedLength(s)
  }
  const added = [video, audio].filter((x) => x.clips.length)
  if (!added.length || p.tracks.length + added.length > MAX_TRACKS) return p
  return { ...p, tracks: [...(video.clips.length ? [video] : []), ...p.tracks, ...(audio.clips.length ? [audio] : [])] }
}

export function setTrackMuted(p: Project, trackId: string, muted: boolean): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, muted } : t)) }
}

/** Removes a track (never the last video layer). */
export function removeTrack(p: Project, trackId: string): Project {
  const t = p.tracks.find((x) => x.id === trackId)
  if (!t || (t.kind === 'video' && videoTracks(p).length <= 1)) return p
  return { ...p, tracks: p.tracks.filter((x) => x.id !== trackId) }
}

/** Silences every audio track (or gives the sound back). */
export function setAllMuted(p: Project, muted: boolean): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.kind === 'audio' ? { ...t, muted } : t)) }
}

/** Applies `speed` to every clip. */
export function setAllSpeeds(p: Project, speed: number): Project {
  return mapTracks(p, (t) => settle(t.clips.map((c) => ({ ...c, speed }))))
}

// --- Frame ----------------------------------------------------------------------------------------

/** Every clip is fitted into the frame of the base layer's first clip (like the exporter does). */
export function canvasOf(p: Project, sources: Sources): Size {
  const s = sources[baseTrack(p)?.clips[0]?.mediaId ?? allClips(p)[0]?.mediaId ?? '']
  return { w: Math.max(2, s?.size.w || 16), h: Math.max(2, s?.size.h || 9) }
}

/** The canvas after the quarter turns. */
export function turned(canvas: Size, rot: number): Size {
  return rot % 2 ? { w: canvas.h, h: canvas.w } : canvas
}

const FULL: VideoRect = { x: 0, y: 0, w: 1, h: 1 }

/** Crop in pixels of the turned frame `fs` (top-left based). */
export function cropRect(f: Frame, fs: Size): { x: number; y: number; w: number; h: number } {
  const r = f.crop ?? FULL
  return { x: r.x * fs.w, y: r.y * fs.h, w: r.w * fs.w, h: r.h * fs.h }
}

/** Normalized rect ↔ the photo editor's centered pixel crop (used by its crop overlay). */
export function toCentered(r: VideoRect | null, fs: Size): Crop {
  const v = r ?? FULL
  return { cx: (v.x + v.w / 2 - 0.5) * fs.w, cy: (v.y + v.h / 2 - 0.5) * fs.h, w: v.w * fs.w, h: v.h * fs.h }
}

export function fromCentered(c: Crop, fs: Size): VideoRect | null {
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const w = clamp(c.w / fs.w)
  const h = clamp(c.h / fs.h)
  const x = clamp((c.cx - c.w / 2) / fs.w + 0.5)
  const y = clamp((c.cy - c.h / 2) / fs.h + 0.5)
  if (w > 0.999 && h > 0.999) return null
  return { x: Math.min(x, 1 - w), y: Math.min(y, 1 - h), w, h }
}

/** Turns the result 90° counter-clockwise (the crop and ratio turn along). */
export function rotateLeft(f: Frame): Frame {
  const c = f.crop
  return {
    // A mirrored frame turns the other way in source terms.
    rot: (f.rot + (f.flip ? 3 : 1)) % 4,
    flip: f.flip,
    crop: c ? { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w } : null,
    aspect: f.aspect ? 1 / f.aspect : null,
  }
}

export function rotateRight(f: Frame): Frame {
  return rotateLeft(rotateLeft(rotateLeft(f)))
}

export function flipHorizontal(f: Frame): Frame {
  const c = f.crop
  return { ...f, flip: !f.flip, crop: c ? { ...c, x: 1 - c.x - c.w } : null }
}

/** Largest centered crop with ratio `aspect` (w/h) of the turned frame; `null` = free (keeps the crop). */
export function withAspect(f: Frame, aspect: number | null, fs: Size): Frame {
  if (aspect === null) return { ...f, aspect: null }
  return { ...f, aspect, crop: fromCentered(maxCrop(fs, 0, aspect), fs) }
}

// --- Export ---------------------------------------------------------------------------------------

/** Size of the result before any downscaling (even numbers, as encoders want). */
export function outputFrame(p: Project, sources: Sources): Size {
  const fs = turned(canvasOf(p, sources), p.frame.rot)
  const c = cropRect(p.frame, fs)
  return { w: Math.max(2, Math.round(c.w) & ~1), h: Math.max(2, Math.round(c.h) & ~1) }
}

/** `size` scaled so its short side is at most `shortSide` and long side at most `longSide`. */
export function scaled(size: Size, shortSide?: number | null, longSide?: number | null): Size {
  let k = 1
  if (shortSide) k = Math.min(k, shortSide / Math.min(size.w, size.h))
  if (longSide) k = Math.min(k, longSide / Math.max(size.w, size.h))
  return { w: Math.max(2, Math.round(size.w * k) & ~1), h: Math.max(2, Math.round(size.h * k) & ~1) }
}

/** `12.345` → `0:12.3`; hours when needed. */
export function formatTime(seconds: number, decimals = 1): string {
  const s = Math.max(0, seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const secText = sec.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${secText}` : `${m}:${secText}`
}

/** Speed label: `0.5×`, `2×`. */
export function speedLabel(v: number): string {
  return `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}×`
}
