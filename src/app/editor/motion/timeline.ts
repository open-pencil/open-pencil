import { ref, type Ref } from 'vue'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { isSprite } from '@open-pencil/scene-graph/sprite'

import type { EditorStore } from '@/app/editor/active-store'

/** What is picked on the timeline: a keyframe, the segment that arrives at it, or a preset's bar. */
export type TimelinePick =
  | { kind: 'keyframe' | 'segment'; nodeId: string; address: string; index: number }
  | { kind: 'preset'; nodeId: string; index: number }

/** The Motion timeline's own state for one document: what is picked, folded, and how far zoomed. */
export interface TimelineUI {
  pick: Ref<TimelinePick | null>
  collapsed: Ref<ReadonlySet<string>>
  /** Pixels a second of the timeline takes; null fits the whole timeline in the lanes. */
  pixelsPerSecond: Ref<number | null>
  /** The moment at the lanes' leading edge while zoomed in, in seconds. */
  scrolled: Ref<number>
}

const states = new WeakMap<EditorStore, TimelineUI>()

export function timelineUI(store: EditorStore): TimelineUI {
  let state = states.get(store)
  if (!state) {
    state = {
      pick: ref<TimelinePick | null>(null),
      collapsed: ref<ReadonlySet<string>>(new Set()),
      pixelsPerSecond: ref<number | null>(null),
      scrolled: ref(0)
    }
    states.set(store, state)
  }
  return state
}

/** The frame whose timeline the selection is on: the top-level frame holding its first layer. */
export function timelineFrameOf(graph: SceneGraph, ids: Iterable<string>): string | null {
  for (const id of ids) {
    if (!graph.getNode(id)?.parentId) continue
    // Bounded by the graph's own walk, which stops on a parent cycle in bad data.
    const top = graph.closest(id, (node) => graph.getNode(node.parentId ?? '')?.type === 'CANVAS')
    return top?.type === 'FRAME' ? top.id : null
  }
  return null
}

/** The first sprite on a page, whose frames the timeline shows when nothing is picked. */
export function pageSpriteOf(graph: SceneGraph, pageId: string): string | null {
  return graph.getChildren(pageId).find((node) => isSprite(node))?.id ?? null
}
