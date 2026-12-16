import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { layoutSizing, type LayoutSizingAxis } from '@open-pencil/scene-graph/layout'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { axesSizedByOwnLayout } from './axis-sizing'

export type GeometryWriter = 'parent' | 'own layout' | 'constraints'

interface HeldPlacement {
  placedFor: Size
  hugged: Size
}

const heldThroughOwnHug = new WeakMap<SceneNode, HeldPlacement>()

const SCREEN_AXES = { width: 'HORIZONTAL', height: 'VERTICAL' } as const satisfies Record<
  keyof Size,
  LayoutSizingAxis
>

function filledFromParent(graph: SceneGraph, frame: SceneNode, axis: keyof Size): boolean {
  const parent = frame.parentId ? graph.getNode(frame.parentId) : undefined
  return (
    parent !== undefined &&
    layoutSizing(graph, frame, SCREEN_AXES[axis]) === 'FILL' &&
    layoutSizing(graph, parent, SCREEN_AXES[axis]) !== 'HUG'
  )
}

function sizeOf(frame: SceneNode): Size {
  return { width: frame.width, height: frame.height }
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
  const filled = {
    width: own.width && filledFromParent(graph, frame, 'width'),
    height: own.height && filledFromParent(graph, frame, 'height')
  }
  const held = heldThroughOwnHug.get(frame)
  if (writer === 'own layout') {
    if (filled.width || filled.height) {
      heldThroughOwnHug.set(frame, { placedFor: held?.placedFor ?? before, hugged: sizeOf(frame) })
    }
    return {
      width: own.width ? frame.width : before.width,
      height: own.height ? frame.height : before.height
    }
  }
  heldThroughOwnHug.delete(frame)
  const startOn = (axis: keyof Size) => {
    if (!own[axis]) {
      return before[axis]
    }
    if (!filled[axis]) {
      return frame[axis]
    }
    return held && held.hugged[axis] === before[axis] ? held.placedFor[axis] : before[axis]
  }
  return { width: startOn('width'), height: startOn('height') }
}

export function forgetGroupPlacement(frame: SceneNode): void {
  heldThroughOwnHug.delete(frame)
}
