import { omit } from 'es-toolkit/object'

import { resizedGeometryChanges } from '../resize'
import type { SceneNode } from '../types'
import type { VariableBindings } from './style-bindings'

/**
 * The paths and outlines a layer takes when a bound width or height in `sized` resizes it, scaled
 * as a resize scales them. Strokes a resize of path text scales keep a bound weight instead.
 */
export function boundSizeGeometry(
  node: SceneNode,
  sized: Pick<Partial<SceneNode>, 'width' | 'height'>,
  bindings: VariableBindings
): Partial<SceneNode> {
  if (sized.width === undefined && sized.height === undefined) return {}
  const geometry = resizedGeometryChanges(
    node,
    node,
    sized.width ?? node.width,
    sized.height ?? node.height
  )
  return bindings.strokeWeight ? omit(geometry, ['strokes']) : geometry
}
