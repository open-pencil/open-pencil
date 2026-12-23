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

/**
 * What a layer needs while its height animates, whatever its variants set: it is clipped to
 * that height, which a stack must not shrink and which counts its padding.
 */
const WHILE_SLIDING = 'overflow: hidden; flex-shrink: 0; box-sizing: border-box;'

/** The animation each `data-state` of a sliding layer plays, named after the layer's class. */
export function collapseAnimations(
  element: StateElement,
  className: string
): { state: (typeof STATES)[number]; name: string; animation: string }[] {
  const { collapses } = element
  if (!collapses) return []
  // Tailwind reads `_` in an arbitrary value as a space, so the name has none.
  const layer = className.replace(/_+/g, '-')
  // Components of one name share their keyframes where Tailwind styles them, and the gap is
  // part of what a keyframe does, so also of its name.
  const gap = collapses.gap?.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')
  return STATES.map((state) => {
    const name = `${layer}-${state === 'open' ? 'open' : 'close'}${gap ? `-gap-${gap}` : ''}`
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
    const closed = `height: 0; min-height: 0; padding-block: 0; border-block-width: 0;${margin} ${WHILE_SLIDING}`
    const open = `height: ${height}; ${WHILE_SLIDING}`
    return collapseAnimations(element, classes.get(element) ?? '').map(({ state, name }) => {
      const [from, to] = state === 'open' ? [closed, open] : [open, closed]
      return `@keyframes ${name} { from { ${from} } to { ${to} } }`
    })
  })
}
