import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { hasBehaviour } from '@open-pencil/scene-graph/behaviours'
import { DECK_TYPES } from '@open-pencil/scene-graph/generated'

import { leadsElsewhere } from './interactions'
import { changesVariant } from './variants'

type IsLive = (graph: SceneGraph, node: SceneNode) => boolean

/** What runs live wherever it is: a control, a code component, or a "Change to". */
const isLiveLayer: IsLive = (graph, node) =>
  node.type === 'COMPONENT_RENDER' || hasBehaviour(graph, node) || changesVariant(graph, node)

/** What runs live on a screen of a prototype: that, a link, or a frame that scrolls. */
const isLiveOnScreen: IsLive = (graph, node) =>
  isLiveLayer(graph, node) || node.scrollDirection !== 'NONE' || leadsElsewhere(graph, node)

/** Whether the layer or one under it is live. */
function containsLiveLayer(graph: SceneGraph, node: SceneNode, isLive: IsLive): boolean {
  return (
    isLive(graph, node) ||
    graph.getChildren(node.id).some((child) => containsLiveLayer(graph, child, isLive))
  )
}

/**
 * Whether a layer runs as a live island: one shown that holds a control, a code component, an
 * instance an interaction changes to another variant, or what makes it a screen of a prototype, a
 * link or a part that scrolls, and is no component.
 */
export function runsAsIsland(
  graph: SceneGraph,
  node: SceneNode,
  isLive: IsLive = isLiveOnScreen
): boolean {
  return (
    node.visible &&
    node.type !== 'COMPONENT' &&
    node.type !== 'COMPONENT_SET' &&
    containsLiveLayer(graph, node, isLive)
  )
}

/**
 * The layers of a slide, or of any other layer, that run as live islands (`runsAsIsland`), as a
 * presentation shows them.
 */
export function slideIslandRoots(graph: SceneGraph, slideId: string): string[] {
  return (
    graph
      .getChildren(slideId)
      // A deck's own player moves between its slides, so links on them lead nowhere.
      .filter((node) => runsAsIsland(graph, node, isLiveLayer))
      .map((node) => node.id)
  )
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
