import type {
  MotionOutlineLayer,
  MotionOutlinePreset,
  MotionOutlineTrack
} from '@open-pencil/scene-graph/motion'
import { isRecord } from '@open-pencil/std/records'

/** A row of the timeline's tree: a layer that moves, then its presets and keyed fields under it. */
export type MotionTimelineItem =
  | { kind: 'layer'; key: string; layer: MotionOutlineLayer; children: MotionTimelineItem[] }
  | { kind: 'preset'; key: string; layer: MotionOutlineLayer; preset: MotionOutlinePreset }
  | { kind: 'track'; key: string; layer: MotionOutlineLayer; track: MotionOutlineTrack }

/** The outline of a frame's motion as the rows of its timeline. */
export function timelineItems(outline: readonly MotionOutlineLayer[]): MotionTimelineItem[] {
  return outline.map((layer) => ({
    kind: 'layer',
    key: layer.node.id,
    layer,
    children: [
      ...layer.presets.map((preset) => ({
        kind: 'preset' as const,
        key: `${layer.node.id}/preset/${preset.index}`,
        layer,
        preset
      })),
      ...layer.tracks.map((track) => ({
        kind: 'track' as const,
        key: `${layer.node.id}/${track.address}`,
        layer,
        track
      }))
    ]
  }))
}

const ITEM_KINDS: readonly unknown[] = [
  'layer',
  'preset',
  'track'
] satisfies MotionTimelineItem['kind'][]

function isTimelineItem(value: unknown): value is MotionTimelineItem {
  return isRecord(value) && ITEM_KINDS.includes(value.kind)
}

/** A row as the tree's virtualizer hands it back, which it does without its type. */
export function toTimelineItem(value: unknown): MotionTimelineItem {
  if (isTimelineItem(value)) return value
  throw new Error('[open-pencil] Invalid timeline row')
}
