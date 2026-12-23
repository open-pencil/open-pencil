import { allElements, parentOf, replaceElement } from '#dom-css/behaviours/states/layers'
import { stateStyles, type StateStylesOptions } from '#dom-css/behaviours/states/model'
import type { StateElement, StateStyles } from '#dom-css/behaviours/states/types'
import { behaviourTransitionCSS } from '#dom-css/behaviours/transition'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Behaviour } from '@open-pencil/scene-graph/behaviours'

import { behaviourParts } from './parts'

/** The gap a column stack leaves above `element`, when something comes before it. */
function gapAbove(parent: StateElement, element: StateElement): string | undefined {
  const { display, gap } = parent.base
  if (display !== 'flex' || parent.base['flex-direction'] !== 'column') return undefined
  if (parent.children.indexOf(element) <= 0) return undefined
  return parent.base['row-gap'] ?? gap
}

/**
 * A collapsible's content that eases its height open and closed with the behaviour's
 * transition. It is styled as it is drawn open, so that nothing in it disappears while it
 * closes; Reka and Radix hide it once it has.
 */
export function collapseContent(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour | null,
  styles: StateStyles,
  options: StateStylesOptions
): void {
  if (behaviour?.kind !== 'collapsible') return
  const transition = behaviourTransitionCSS(graph, set)
  if (!transition) return
  const { parts } = behaviourParts(graph, set, behaviour, styles)
  const content = [...parts].find(([, part]) => part === 'content')?.[0]
  const parent = content && parentOf(styles.root, content)
  if (!content || !parent) return
  const open = stateStyles(graph, set, { ...options, holding: { type: 'state', value: 'open' } })
  const drawn = open && allElements(open.root).find((element) => element.key === content.key)
  if (!drawn) return
  // Clipping would let flexbox shrink it in a stack too short for it, which Figma never does.
  drawn.base = { 'flex-shrink': '0', ...drawn.base, overflow: 'hidden' }
  drawn.collapses = { ...transition, gap: gapAbove(parent, content) }
  replaceElement(styles.root, content, drawn)
}
