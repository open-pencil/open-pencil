import { easingToCSS } from '#dom-css/tokens/values'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  resolveSlideTransition,
  transitionFrames,
  type SlideFrame
} from '@open-pencil/scene-graph/slides'
import { easingSeconds } from '@open-pencil/scene-graph/variables'

/** How a slide gives way to the next as the page plays it, and when it does by itself. */
export interface SlideTransitionCSS {
  /** The `@keyframes` and rules that play it while the stage names the slide as the one left. */
  rules: string[]
  /** Seconds it plays; 0 for a cut. */
  seconds: number
  /** Seconds after the slide appears that the deck moves on by itself, or null for a click. */
  delay: number | null
}

const round = (value: number) => Number(value.toFixed(4))

/** A slide's frame as CSS: its move, in pixels of the slide's own size, and its opacity. */
function frameCSS(frame: SlideFrame, size: { width: number; height: number }): string {
  return `translate: ${round(frame.x * size.width)}px ${round(frame.y * size.height)}px; opacity: ${round(frame.opacity)}`
}

/**
 * The transition from slide `index` to the next as CSS, from the player's own frames: each slide's
 * move, opacity, and darkening change evenly with the transition's position, so the frames at its
 * start and end, eased by its easing, are the frames between. The darkening is the slide's
 * `::after`, black at the frame's dim; the slide drawn on top is raised.
 */
export function slideTransitionCSS(
  graph: SceneGraph,
  slide: SceneNode,
  index: number,
  /** The sizes of the slide left and the one coming, which each moves by fractions of. */
  sizes: Record<'from' | 'to', { width: number; height: number }>
): SlideTransitionCSS {
  const transition = resolveSlideTransition(graph, slide)
  if (!transition) return { rules: [], seconds: 0, delay: null }
  const { delay } = transition
  if (transition.style === 'NONE') return { rules: [], seconds: 0, delay }
  const seconds = round(easingSeconds(transition.easing, transition.duration))
  const start = transitionFrames(transition.style, 0)
  const end = transitionFrames(transition.style, 1)
  const timing = `${seconds}s ${easingToCSS(transition.easing)} both`
  const rules: string[] = []
  for (const role of ['from', 'to'] as const) {
    const name = `deck-${index}-${role}`
    rules.push(
      `@keyframes ${name} { from { ${frameCSS(start[role], sizes[role])} } to { ${frameCSS(end[role], sizes[role])} } }`,
      `@keyframes ${name}-dim { from { opacity: ${round(start[role].dim)} } to { opacity: ${round(end[role].dim)} } }`,
      `.op-deck[data-leaving="${index}"] [data-deck-role="${role}"] { animation: ${name} ${timing}; z-index: ${start.above === role ? 2 : 1} }`,
      `.op-deck[data-leaving="${index}"] [data-deck-role="${role}"]::after { animation: ${name}-dim ${timing} }`
    )
  }
  return { rules, seconds, delay }
}
