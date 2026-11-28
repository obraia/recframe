import { AudioLines, Blend, Crop, Gauge, MousePointer2, Scissors, type LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import type { MessageKey } from '@/i18n'
import type { Clip, Project, Size, Sources } from './model'
import { CursorPanel } from './CursorPanel'
import { AudioPanel, FramePanel, SpeedPanel, TrimPanel } from './panels'
import type { PickerTab } from './MediaPicker'
import type { TimelinePlayer } from './player'
import type { EditCaps } from './types'
import { TransitionPanel } from './TransitionPanel'

/**
 * Editor tools. Each tool is a panel beside the timeline acting on the project through `ToolContext`;
 * adding a feature = adding a `ToolDef` here (and, when the export must draw something new, a field
 * in `model.ts` that `render.ts` and the preview read).
 */

export interface ToolContext {
  wide: boolean
  project: Project
  sources: Sources
  caps: EditCaps
  player: TimelinePlayer
  /** Clip the clip tools act on. */
  clip: Clip | null
  /** The turned frame (before the crop), for aspect ratios. */
  frameSize: Size
  set: (next: Project | ((p: Project) => Project), tag?: string) => void
  seal: () => void
  split: () => void
  /** Pick videos to append at the end, or to put on a new layer at the playhead. */
  /** Pick recordings or imported files to append at the end, or to put at the playhead. */
  openPicker: (mode: 'append' | 'layer', tab?: PickerTab) => void
  openExport: () => void
}

export type ToolId = 'trim' | 'speed' | 'transition' | 'frame' | 'cursor' | 'audio'

export interface ToolDef {
  id: ToolId
  icon: LucideIcon
  label: MessageKey
  Panel: ComponentType<{ ctx: ToolContext }>
  /** The stage shows the whole frame with crop handles. */
  cropping?: boolean
  /** The timeline shows a button at every cut between clips. */
  cuts?: boolean
}

export const TOOLS: ToolDef[] = [
  { id: 'trim', icon: Scissors, label: 'videoEditor.tool.trim', Panel: TrimPanel },
  { id: 'speed', icon: Gauge, label: 'videoEditor.tool.speed', Panel: SpeedPanel },
  { id: 'transition', icon: Blend, label: 'videoEditor.tool.transition', Panel: TransitionPanel, cuts: true },
  { id: 'frame', icon: Crop, label: 'videoEditor.tool.frame', Panel: FramePanel, cropping: true },
  { id: 'cursor', icon: MousePointer2, label: 'videoEditor.tool.cursor', Panel: CursorPanel },
  { id: 'audio', icon: AudioLines, label: 'videoEditor.tool.audio', Panel: AudioPanel },
]
