/**
 * A layer that slides open and closed, as a collapsible's content does with a transition.
 * Reka and Radix mark it `data-state`, give it the height it has open, and keep it mounted
 * while a CSS animation plays, which a transition could not do.
 */
import { allElements } from './layers'
import { layerClassNames } from './names'
import type { StateElement, StateStyles } from './types'

/** The library a component's primitives come from, which names the open height after itself. */
export type Primitives = 'reka' | 'radix'

const STATES = ['open', 'closed'] as const

/** The animation each `data-state` of a sliding layer plays, named after the layer's class. */
export function collapseAnimations(
  element: StateElement,
  className: string
): { state: (typeof STATES)[number]; name: string; animation: string }[] {
  const { collapses } = element
  if (!collapses) return []
  // Tailwind reads `_` in an arbitrary value as a space, so the name has none.
  const layer = className.replace(/_+/g, '-')
  return STATES.map((state) => {
    const name = `${layer}-${state === 'open' ? 'open' : 'close'}`
    return { state, name, animation: `${name} ${collapses.duration} ${collapses.easing}` }
  })
}

/** The keyframes of every sliding layer, between nothing and the height it has open. */
export function collapseKeyframes(styles: StateStyles, primitives: Primitives): string[] {
  const sliding = allElements(styles.root).filter((element) => element.collapses)
  if (sliding.length === 0) return []
  const classes = layerClassNames(styles)
  const height = `var(--${primitives}-collapsible-content-height)`
  return sliding.flatMap((element) => {
    const gap = element.collapses?.gap
    // Padding and borders would hold the box open, and a stack's gap would jump away at the end.
    const margin = gap ? ` margin-top: calc(-1 * ${gap});` : ''
    const closed = `height: 0; min-height: 0; padding-block: 0; border-block-width: 0;${margin}`
    return collapseAnimations(element, classes.get(element) ?? '').map(({ state, name }) =>
      state === 'open'
        ? `@keyframes ${name} { from { ${closed} } to { height: ${height}; } }`
        : `@keyframes ${name} { from { height: ${height}; } to { ${closed} } }`
    )
  })
}
