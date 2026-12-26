import type { SceneNode } from '../types'
import { sidesApartChanges, type SidedField } from './sides'

const CORNERS = [
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius'
] as const

/** A layer's radius, once for every corner and once per corner. */
export const CORNER_RADIUS_SIDES: SidedField = {
  whole: 'cornerRadius',
  sides: CORNERS,
  independent: 'independentCorners'
}

/** One corner's radius, which a layer draws on its own once its corners are apart. */
export function isCornerRadiusField(field: string): field is (typeof CORNERS)[number] {
  return (CORNERS as readonly string[]).includes(field)
}

/** The changes that draw a layer's radius corner by corner (`sidesApartChanges`). */
export function independentCornerChanges(node: SceneNode): Partial<SceneNode> {
  return sidesApartChanges(node, CORNER_RADIUS_SIDES)
}
