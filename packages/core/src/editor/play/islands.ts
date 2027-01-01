import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { hasBehaviour } from '@open-pencil/scene-graph/behaviours'
import { DECK_TYPES } from '@open-pencil/scene-graph/generated'

import { changesVariant } from './variants'

/** Whether the layer or one under it runs live: a control, a code component, or a "Change to". */
function containsLiveLayer(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type === 'COMPONENT_RENDER' || hasBehaviour(graph, node) || changesVariant(graph, node))
    return true
  return graph.getChildren(node.id).some((child) => containsLiveLayer(graph, child))
}

/**
 * Whether a layer runs as a live island: one shown that holds a control, a code component, or
 * an instance an interaction changes to another variant, and is no component.
 */
export function runsAsIsland(graph: SceneGraph, node: SceneNode): boolean {
  return (
    node.visible &&
    node.type !== 'COMPONENT' &&
    node.type !== 'COMPONENT_SET' &&
    containsLiveLayer(graph, node)
  )
}

/**
 * The layers of a slide, or of any other layer, that run as live islands (`runsAsIsland`), as a
 * presentation shows them.
 */
export function slideIslandRoots(graph: SceneGraph, slideId: string): string[] {
  return graph
    .getChildren(slideId)
    .filter((node) => runsAsIsland(graph, node))
    .map((node) => node.id)
}

/** A deck's shown slides, in its grid's shown rows. */
function deckSlides(graph: SceneGraph, gridId: string): SceneNode[] {
  return graph
    .getChildren(gridId)
    .filter((row) => row.visible)
    .flatMap((row) => graph.getChildren(row.id))
    .filter((slide) => slide.type === 'SLIDE' && slide.visible)
}

/**
 * The layers a previewing canvas runs as live islands: each top-level layer of the page that
 * `runsAsIsland`, so what is live inside it and the layout around it run as real components. In a
 * deck they are the slides' own top-level layers, so each slide keeps its build and the deck is
 * not one island. The canvas leaves them to the islands.
 */
export function playIslandRoots(graph: SceneGraph, pageId: string): string[] {
  return graph.getChildren(pageId).flatMap((node) => {
    if (DECK_TYPES.has(node.type))
      return node.visible
        ? deckSlides(graph, node.id).flatMap((slide) => slideIslandRoots(graph, slide.id))
        : []
    return runsAsIsland(graph, node) ? [node.id] : []
  })
}
