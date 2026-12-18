import { allElements } from '#dom-css/behaviours/states/layers'
import type { StateElement, StateRule } from '#dom-css/behaviours/states/types'
import { isShadowCarrier } from '#dom-css/shadow-carrier'

import { rendersButton, resetButton } from '../buttons'
import type { GeneratedKind } from '../model'
import type { ComponentReferences, UsedLayer } from '../references'

function soleElementBesideShadows(element: StateElement): StateElement | undefined {
  const content = element.children.filter((child) => !isShadowCarrier(child))
  const [only] = content
  return content.length === 1 && only.type === 'element' ? only : undefined
}

/** Whether a rule draws a look the open state shows, perhaps only for some variant props. */
const opensLook = (rule: StateRule) =>
  !rule.on &&
  rule.conditions.some((condition) => condition.type === 'state') &&
  rule.conditions.every((condition) => condition.type === 'state' || condition.type === 'prop')

/**
 * The control in the trigger frame a person activates: a generated component that renders a
 * button, which the frame holds alone, through frames that hold only it. A frame on the way that
 * draws an open look tests the button for it, so it never becomes a button around a button.
 */
function focusTarget(
  frame: StateElement,
  used: ReadonlyMap<StateElement, UsedLayer>,
  focusable: (layer: UsedLayer) => boolean
): StateElement | undefined {
  for (let current = frame; ;) {
    const only = soleElementBesideShadows(current)
    if (!only) return undefined
    const layer = used.get(only)
    if (layer) return focusable(layer) ? only : undefined
    current = only
  }
}

/**
 * A trigger frame that holds no button renders as one, so Enter and Space open the overlay as a
 * click does. It keeps the frame's look and lays out as the block the frame was drawn as.
 */
function frameAsButton(frame: StateElement): void {
  resetButton(frame)
  if (!Object.hasOwn(frame.base, 'display')) frame.base = { ...frame.base, display: 'block' }
}

/**
 * Puts an overlay's renderless trigger on what a person activates, which Reka and Radix focus
 * again when the content closes: the button the trigger frame holds, or else the frame, which
 * then renders as a button itself. A select's trigger is the library's own button. The
 * trigger's open look, with the variant props it is drawn for, tests the trigger, which Reka and
 * Radix mark open, where the root renders no element to carry the state: a frame around the
 * button tests that it holds it open. Returns the frame that
 * renders as a button itself, if any; none for a component that is no overlay.
 */
export function placeTrigger(
  overlay: object | null,
  kind: GeneratedKind,
  { parts, used }: { parts: Map<StateElement, string>; used: ReadonlyMap<StateElement, UsedLayer> },
  references: ComponentReferences = new Map()
): StateElement | null {
  if (!overlay) return null
  // A generated component that renders its root as a button takes focus.
  const focusable = (layer: UsedLayer) =>
    layer.type === 'reference' &&
    [...references.values()].some(
      (reference) => reference.name === layer.component && rendersButton(reference.kind)
    )
  const frame = [...parts].find(([, part]) => part === 'trigger')?.[0]
  if (!frame) return null
  const target = kind === 'select' ? undefined : focusTarget(frame, used, focusable)
  if (target) {
    parts.delete(frame)
    parts.set(target, 'trigger')
  }
  const trigger = target ?? frame
  for (const element of allElements(frame))
    for (const rule of element.rules) if (opensLook(rule)) rule.on = trigger
  if (target || kind === 'select') return null
  frameAsButton(frame)
  return frame
}
