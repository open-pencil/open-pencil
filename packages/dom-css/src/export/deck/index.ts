import type { DesignDocument, DesignElement } from '#dom-css/types'
import { compact } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { presentedSlides, slideGrid } from '@open-pencil/scene-graph/slides'
import { appendAll } from '@open-pencil/std/arrays'

import { sceneNodesToDesignDocument, type SceneGraphToDesignOptions } from '../projection'
import { DECK_SCRIPT } from './script'
import { slideTransitionCSS } from './transitions'

export { DECK_SCRIPT } from './script'
export { slideTransitionCSS, type SlideTransitionCSS } from './transitions'

/**
 * The page's own styles: a black room with the stage in its middle, one slide shown at a time,
 * the stage as large as the slide on show, which the script sets.
 */
function deckCSS(size: { width: number; height: number }): string {
  return [
    'html,body{height:100%;overflow:hidden;background:#000}',
    '.op-deck{position:fixed;inset:0;cursor:pointer}',
    // Centred by its own middle, so scaling it to the window keeps it there.
    `.op-deck-stage{position:absolute;left:50%;top:50%;translate:-50% -50%;width:${size.width}px;height:${size.height}px;overflow:hidden}`,
    // Centred in the stage, which a transition between slides of two sizes makes the larger.
    '.op-deck-slide{position:absolute;left:50%;top:50%;display:none}',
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
  // A hidden slide is not drawn, so it is not presented either.
  const slides = compact(presentedSlides(graph, pageId).map((id) => graph.getNode(id))).filter(
    (slide) => slide.visible
  )
  const first = slides.at(0)
  if (!first) return null
  const size = { width: first.width, height: first.height }
  // Each slide at its own size, not where the grid places it.
  const ids = slides.map((slide) => slide.id)
  const projected = sceneNodesToDesignDocument(graph, ids, { ...options, placeRoots: false })
  const drawn = new Map(
    projected.children.flatMap((node) =>
      node.type === 'element' && node.sourceSceneNodeId ? [[node.sourceSceneNodeId, node]] : []
    )
  )
  const rules: string[] = []
  const sections = slides.flatMap((slide, index): DesignElement[] => {
    const element = drawn.get(slide.id)
    if (!element) return []
    const next = slides.at(index + 1) ?? slide
    const transition = slideTransitionCSS(graph, slide, index, {
      from: { width: slide.width, height: slide.height },
      to: { width: next.width, height: next.height }
    })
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
        inlineStyle: {
          width: `${slide.width}px`,
          height: `${slide.height}px`,
          'margin-left': `${-slide.width / 2}px`,
          'margin-top': `${-slide.height / 2}px`
        },
        children: [element]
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
