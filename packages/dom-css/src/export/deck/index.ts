import type { DesignDocument, DesignElement } from '#dom-css/types'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { presentedSlides, slideGrid } from '@open-pencil/scene-graph/slides'
import { appendAll } from '@open-pencil/std/arrays'

import { sceneNodesToDesignDocument, type SceneGraphToDesignOptions } from '../projection'
import { DECK_SCRIPT } from './script'
import { slideTransitionCSS } from './transitions'

export { DECK_SCRIPT } from './script'
export { slideTransitionCSS, type SlideTransitionCSS } from './transitions'

/** The page's own styles: a black room with the stage in its middle, one slide shown at a time. */
function deckCSS(size: { width: number; height: number }): string {
  return [
    'html,body{height:100%;overflow:hidden;background:#000}',
    '.op-deck{position:fixed;inset:0;cursor:pointer}',
    // Centred by its own middle, so scaling it to the window keeps it there.
    `.op-deck-stage{position:absolute;left:50%;top:50%;translate:-50% -50%;width:${size.width}px;height:${size.height}px;overflow:hidden}`,
    '.op-deck-slide{position:absolute;inset:0;display:none}',
    '.op-deck-slide[data-shown]{display:block}',
    ".op-deck-slide::after{content:'';position:absolute;inset:0;background:#000;opacity:0;pointer-events:none}",
    '@media (prefers-reduced-motion: reduce){.op-deck-slide,.op-deck-slide::after{animation:none!important}}'
  ].join('')
}

/**
 * The deck on `pageId` as a page that presents it, or null for a page with no slides to present:
 * each slide not skipped in a stage of the slides' size, with the transition it gives way by, and
 * the script that steps through builds and slides. A deck page that is exported whole, as a
 * standalone page, is this page.
 */
export function deckDocument(
  graph: SceneGraph,
  pageId: string,
  options: Pick<SceneGraphToDesignOptions, 'vectorElement'> = {}
): DesignDocument | null {
  const ids = presentedSlides(graph, pageId)
  const first = ids[0] ? graph.getNode(ids[0]) : undefined
  if (!first) return null
  const size = { width: first.width, height: first.height }
  // Each slide fills the stage at its own size, not where the grid places it.
  const projected = sceneNodesToDesignDocument(graph, ids, { ...options, placeRoots: false })
  const rules: string[] = []
  const sections = ids.flatMap((id, index): DesignElement[] => {
    const slide = graph.getNode(id)
    const drawn = projected.children.at(index)
    if (!slide || drawn?.type !== 'element') return []
    const transition = slideTransitionCSS(graph, slide, index, size)
    appendAll(rules, transition.rules)
    return [
      {
        type: 'element',
        tagName: 'section',
        attrs: {
          class: 'op-deck-slide',
          'data-seconds': String(transition.seconds),
          ...(transition.delay !== null && { 'data-delay': String(transition.delay) })
        },
        children: [drawn]
      }
    ]
  })
  const stage: DesignElement = {
    type: 'element',
    tagName: 'div',
    attrs: { class: 'op-deck-stage' },
    children: sections
  }
  return {
    ...projected,
    children: [{ type: 'element', tagName: 'div', attrs: { class: 'op-deck' }, children: [stage] }],
    // The deck's script plays builds as it steps through them, in place of a slide's own.
    scripts: [DECK_SCRIPT],
    presentation: { css: deckCSS(size) + rules.join('') }
  }
}

/** Whether `nodeIds` is a deck page's whole content: its grid of slides. */
export function isWholeDeck(
  graph: SceneGraph,
  pageId: string,
  nodeIds: readonly string[]
): boolean {
  const grid = slideGrid(graph, pageId)
  return grid !== undefined && nodeIds.length === 1 && nodeIds[0] === grid.id
}
