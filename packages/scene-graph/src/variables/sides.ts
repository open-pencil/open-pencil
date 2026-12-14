import { omit } from 'es-toolkit/object'

import type { SceneNode } from '../types'

/** The per-side fields of a layer's corner radius and stroke weight. */
export type SideField = keyof Pick<
  SceneNode,
  | 'topLeftRadius'
  | 'topRightRadius'
  | 'bottomLeftRadius'
  | 'bottomRightRadius'
  | 'borderTopWeight'
  | 'borderRightWeight'
  | 'borderBottomWeight'
  | 'borderLeftWeight'
>

/** A value a layer keeps once for every side and once per side, with the flag that picks one. */
export interface SidedField {
  /** The value every side draws while the sides are joined. */
  whole: 'cornerRadius' | 'strokeWeight'
  sides: readonly SideField[]
  independent: 'independentCorners' | 'independentStrokeWeights'
}

/**
 * The changes that draw a layer's value side by side, as Figma keeps it once sides can differ:
 * each side not bound on its own takes the value the layer shows, and a binding of the whole
 * value, which a .fig or .pen file holds as one field, moves to those sides, so each side can then
 * change or be unbound alone.
 */
export function sidesApartChanges(node: SceneNode, field: SidedField): Partial<SceneNode> {
  const { whole, sides, independent } = field
  // Claimed even when already on, so an instance keeps its sides if its component joins them.
  const changes: Partial<SceneNode> = { [independent]: true }
  if (!node[independent]) {
    // A side bound on its own keeps the value its variable gave it.
    for (const side of sides)
      if (!node.boundVariables[side]) Reflect.set(changes, side, node[whole])
  }
  const variableId = node.boundVariables[whole]
  if (!variableId) return changes
  const unbound = sides.filter((side) => !node.boundVariables[side])
  const scale = node.variableBindingScales[whole]
  changes.boundVariables = {
    ...omit(node.boundVariables, [whole]),
    ...Object.fromEntries(unbound.map((side) => [side, variableId]))
  }
  changes.variableBindingScales = {
    ...omit(node.variableBindingScales, [whole]),
    ...(scale === undefined ? {} : Object.fromEntries(unbound.map((side) => [side, scale])))
  }
  return changes
}
