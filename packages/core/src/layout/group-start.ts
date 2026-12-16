import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { layoutSizing } from '@open-pencil/scene-graph/layout'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { axesSizedByOwnLayout } from './axis-sizing'

export type GeometryWriter = 'parent' | 'own layout' | 'constraints'

const placedBeforeOwnHug = new WeakMap<SceneNode, Size>()

function axesFilledFromParent(graph: SceneGraph, frame: SceneNode) {
  return {
    width: layoutSizing(graph, frame, 'HORIZONTAL') === 'FILL',
    height: layoutSizing(graph, frame, 'VERTICAL') === 'FILL'
  }
}

/**
 * The size a frame's grouped layers move from as `writer` resizes it from `before`. In Figma a
 * frame's own Hug grows past an absolute group without moving it (live, 2026-12-16), while a
 * parent that fills the frame moves it. A frame that fills over a Hug is first written at its hug
 * size, then at the size its parent fills: the layers move once, from where they were placed.
 */
export function groupPlacementStart(
  graph: SceneGraph,
  frame: SceneNode,
  before: Size,
  writer: GeometryWriter
): Size {
  const own = axesSizedByOwnLayout(frame)
  const filled = axesFilledFromParent(graph, frame)
  if (writer === 'own layout') {
    if ((own.width && filled.width) || (own.height && filled.height)) {
      placedBeforeOwnHug.set(frame, placedBeforeOwnHug.get(frame) ?? before)
    }
    return {
      width: own.width ? frame.width : before.width,
      height: own.height ? frame.height : before.height
    }
  }
  const placed = placedBeforeOwnHug.get(frame)
  placedBeforeOwnHug.delete(frame)
  const startOn = (axis: keyof Size) => {
    if (!own[axis]) {
      return before[axis]
    }
    if (!filled[axis]) {
      return frame[axis]
    }
    return placed?.[axis] ?? before[axis]
  }
  return { width: startOn('width'), height: startOn('height') }
}

export function forgetGroupPlacement(frame: SceneNode): void {
  placedBeforeOwnHug.delete(frame)
}
