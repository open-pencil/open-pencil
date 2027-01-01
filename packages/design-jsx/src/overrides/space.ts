import type { SceneNode } from '@open-pencil/scene-graph'
import { parseCSSTransform3d, transformOriginFromCSS } from '@open-pencil/scene-graph/css'
import { NO_PERSPECTIVE, NO_TURN, sceneOrNone } from '@open-pencil/scene-graph/transform3d'

import type { LayerProps } from '../schema'

/** A layer's turn out of the plane, and the space a frame's layers turn in. */
export function applySpaceOverrides(props: LayerProps, o: Partial<SceneNode>): void {
  const { transform3d, backface, transformOrigin, perspective, perspectiveOrigin, preserve3d } =
    props
  if (transform3d !== undefined || backface !== undefined) {
    const space = transform3d === undefined ? null : parseCSSTransform3d(transform3d)
    o.transform3d = {
      ...(space ?? NO_TURN),
      backfaceVisible: backface !== 'hidden',
      visible: true
    }
  }
  if (transformOrigin !== undefined) o.transformOrigin = transformOriginFromCSS(transformOrigin)
  if (perspective !== undefined || preserve3d !== undefined || perspectiveOrigin !== undefined) {
    o.scene3d = sceneOrNone({
      perspective: perspective ?? NO_PERSPECTIVE,
      perspectiveOrigin: transformOriginFromCSS(perspectiveOrigin),
      preserve3d: preserve3d === true,
      visible: true
    })
  }
}
