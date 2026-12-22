import { h, type Component, type FunctionalComponent } from 'vue'
import IconCapButt from '~icons/lucide/stroke-line-cap-butt'
import IconCapRound from '~icons/lucide/stroke-line-cap-round'
import IconCapSquare from '~icons/lucide/stroke-line-cap-square'

import type { StrokeCap } from '@open-pencil/scene-graph'

import { connectorCapIcon } from '@/components/icons/connectors'

const PLAIN_ICONS: Partial<Record<StrokeCap, Component>> = {
  NONE: IconCapButt,
  ROUND: IconCapRound,
  SQUARE: IconCapSquare
}

/** The icons draw a line's right end; a start point shows its left one. */
function atStart(icon: Component): FunctionalComponent {
  return (_props, { attrs }) => h(icon, { ...attrs, class: [attrs.class, '-scale-x-100'] })
}

const START_ICONS = new Map(
  Object.entries(PLAIN_ICONS).map(([cap, icon]) => [cap, atStart(icon)] as const)
)

/** The icon for a stroke's cap at its start or end: the plain caps' own, or the drawn head. */
export function strokeCapIcon(cap: StrokeCap, side: 'start' | 'end'): Component | undefined {
  const plain = side === 'start' ? START_ICONS.get(cap) : PLAIN_ICONS[cap]
  return plain ?? connectorCapIcon(cap, side)
}
