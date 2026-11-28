import type { ImportedMedia, InputEvent, MediaKind, MediaMeta, Take } from '@shared/types'

/** A source the editor can use: a recording (take) or an imported video, sound or picture. */
export interface Media {
  id: string
  name: string
  kind: MediaKind
  /** Where the preview and the exporter read it (`media://…`). */
  url: string
  duration_ms: number
  width: number
  height: number
  hasVideo: boolean
  hasAudio: boolean
  /** Recordings only. */
  take: Take | null
  /** What the user did while recording, in seconds of this video (cursor and click effects). */
  events: InputEvent[]
  /** CSS width of the recorded page (sizes the cursor); null for imports. */
  pageWidth: number | null
}

/** A picture is added for this long; it can be stretched up to `IMAGE_SOURCE_S`. */
export const IMAGE_CLIP_S = 5
export const IMAGE_SOURCE_S = 3600

/** Normalized rectangle (0..1). */
export interface VideoRect {
  x: number
  y: number
  w: number
  h: number
}

export type VideoTransitionKind =
  | 'fade'
  | 'fadeblack'
  | 'fadewhite'
  | 'wipeleft'
  | 'wiperight'
  | 'wipeup'
  | 'wipedown'
  | 'slideleft'
  | 'slideright'
  | 'slideup'
  | 'slidedown'
  | 'circleopen'
  | 'circleclose'

/** What the editor allows (fixed here; came from the server in the gallery). */
export interface EditCaps {
  max_clips: number
  min_speed: number
  max_speed: number
  transitions: VideoTransitionKind[]
  max_transition_seconds?: number
}

export const CAPS: EditCaps = {
  max_clips: 100,
  min_speed: 0.25,
  max_speed: 16,
  transitions: ['fade', 'fadeblack', 'fadewhite', 'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'slideleft', 'slideright', 'slideup', 'slidedown', 'circleopen', 'circleclose'],
}

export function mediaOfTake(take: Take, events: InputEvent[]): Media {
  return {
    id: take.id,
    name: take.name,
    kind: 'video',
    url: take.videoUrl,
    duration_ms: Math.round(take.duration * 1000),
    width: take.width,
    height: take.height,
    hasVideo: true,
    hasAudio: take.hasAudio,
    take,
    events,
    pageWidth: take.preset.width,
  }
}

export function mediaOfImport(m: ImportedMedia, meta: MediaMeta): Media {
  return {
    id: `import:${m.id}`,
    name: m.name,
    kind: m.kind,
    url: m.url,
    duration_ms: Math.round((m.kind === 'image' ? IMAGE_SOURCE_S : meta.duration) * 1000),
    width: meta.width,
    height: meta.height,
    hasVideo: meta.hasVideo,
    hasAudio: meta.hasAudio,
    take: null,
    events: [],
    pageWidth: null,
  }
}
