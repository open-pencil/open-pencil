import { buttonReset } from '#dom-css/behaviours/reset'
import type { StateElement } from '#dom-css/behaviours/states/types'

import type { GeneratedKind } from './model'
import type { RepeatedPart } from './repeats'

/** Parts each kind renders as a native button, which the reset clears for the design. */
const BUTTON_PARTS: Record<GeneratedKind, readonly string[]> = {
  button: ['root'],
  switch: ['root'],
  checkbox: ['root'],
  toggle: ['root'],
  collapsible: ['trigger'],
  tabs: ['trigger'],
  radioGroup: [],
  toggleGroup: [],
  accordion: [],
  slider: [],
  progress: [],
  numberField: ['increment', 'decrement'],
  textField: [],
  textarea: [],
  // An overlay's trigger is the design's own element, but a select's is Radix's button.
  popover: [],
  tooltip: [],
  hoverCard: [],
  dropdownMenu: [],
  select: ['trigger'],
  dialog: [],
  plain: [],
  radioGroupItem: ['root'],
  toggleGroupItem: ['root'],
  accordionItem: ['trigger']
}

/** Whether a kind's component renders its root as a button, which takes focus. */
export const rendersButton = (kind: GeneratedKind) => BUTTON_PARTS[kind].includes('root')

/** Clears the native button look from a layer, keeping the styles the design gives it. */
export function resetButton(element: StateElement): void {
  element.base = { ...buttonReset(element.base), ...element.base }
}

/** Clears the native button look from the parts a kind renders as buttons. */
export function resetButtons(
  kind: GeneratedKind,
  parts: ReadonlyMap<StateElement, string>,
  repeated: ReadonlyMap<StateElement, RepeatedPart>
): void {
  const all = [...parts, ...[...repeated].map(([element, item]) => [element, item.part] as const)]
  for (const [element, part] of all) if (BUTTON_PARTS[kind].includes(part)) resetButton(element)
}
