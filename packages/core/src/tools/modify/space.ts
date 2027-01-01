import { isEmptyObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  parseCSSPosition,
  parseCSSTransform3d,
  splitCSSValue,
  transformOriginFromCSS
} from '@open-pencil/scene-graph/css'
import {
  NO_PERSPECTIVE,
  NO_TURN,
  sceneOrNone,
  takesScene3d,
  takesTransform3d
} from '@open-pencil/scene-graph/transform3d'

import type { FigmaAPI } from '#core/figma-api'
import { applyLayerChanges } from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import { toolNumber } from '#core/tools/schema'

/** Written for a layer to lie flat again, or for a frame to lose its perspective. */
const NONE = 'none'

/** The 3D transform functions written, or nothing for `none`. */
function functionsOf(value: string) {
  if (value === NONE) return NO_TURN
  const functions = parseCSSTransform3d(value)
  if (functions) return functions
  throw new Error(
    `Cannot read transform_3d "${value}": expected CSS transform functions without percentages, or "none"`
  )
}

/** An origin as CSS writes it, on a layer of the node's size. */
function originOf(value: string, node: SceneNode): SceneNode['transformOrigin'] {
  if (parseCSSPosition(splitCSSValue(value), node)) return transformOriginFromCSS(value, node)
  throw new Error(
    `Cannot read the origin "${value}": expected a CSS position, such as "left center"`
  )
}

export const space3dInputs = {
  transform_3d: v.optional(
    v.pipe(
      v.string(),
      v.description(
        'Turns the layer out of the plane: CSS transform functions, such as "translateZ(20px) rotateX(30deg) rotateY(-20deg)", or "none"'
      )
    )
  ),
  transform_origin: v.optional(
    v.pipe(
      v.string(),
      v.description('The point transform_3d turns the layer about, as CSS transform-origin')
    )
  ),
  backface_visible: v.optional(
    v.pipe(v.boolean(), v.description('Whether the layer shows once it faces away'))
  ),
  perspective: v.optional(
    v.union([
      v.pipe(v.literal(NONE), v.description('No perspective')),
      toolNumber(
        v.pipe(
          v.number(),
          v.minValue(0),
          v.description("How far a frame's 3D layers are seen from in pixels, as CSS perspective")
        )
      )
    ])
  ),
  perspective_origin: v.optional(
    v.pipe(
      v.string(),
      v.description("Where a frame's 3D layers are seen from, as CSS perspective-origin")
    )
  ),
  preserve_3d: v.optional(
    v.pipe(
      v.boolean(),
      v.description(
        "Whether a frame's layers share one 3D space, as CSS transform-style: preserve-3d; the frame then clips nothing and draws no opacity or effects"
      )
    )
  )
}

const space3dSchema = v.object(space3dInputs)

type Space3dInputs = v.InferOutput<typeof space3dSchema>

/** How the inputs turn a layer, over how it turns now. */
function turned(node: SceneNode, inputs: Space3dInputs): Partial<SceneNode> {
  const { transform_3d: functions, backface_visible: backface, transform_origin: about } = inputs
  const changes: Partial<SceneNode> = {}
  if (functions !== undefined || backface !== undefined) {
    const now = node.transform3d ?? { ...NO_TURN, backfaceVisible: true }
    const turn = functions === undefined ? now : functionsOf(functions)
    const backfaceVisible = backface ?? now.backfaceVisible
    changes.transform3d =
      functions === NONE && backfaceVisible ? null : { ...turn, backfaceVisible, visible: true }
  }
  if (about !== undefined) changes.transformOrigin = originOf(about, node)
  return changes
}

/** The space the inputs give a frame's layers, over the one they have now. */
function spaced(node: SceneNode, inputs: Space3dInputs): Partial<SceneNode> {
  const { perspective, perspective_origin: from, preserve_3d: preserve3d } = inputs
  if (perspective === undefined && from === undefined && preserve3d === undefined) return {}
  const now = node.scene3d ?? {
    perspective: NO_PERSPECTIVE,
    perspectiveOrigin: null,
    preserve3d: false
  }
  return {
    scene3d: sceneOrNone({
      perspective: perspective === NONE ? NO_PERSPECTIVE : (perspective ?? now.perspective),
      perspectiveOrigin: from === undefined ? now.perspectiveOrigin : originOf(from, node),
      preserve3d: preserve3d ?? now.preserve3d,
      visible: true
    })
  }
}

/**
 * Changes how a layer turns, and the space a frame's layers turn in, as the inputs say, and names
 * the fields changed. Throws for a layer that cannot have them, as the Plugin API has no such
 * member on it.
 */
export function turnInSpace(figma: FigmaAPI, nodeId: string, inputs: Space3dInputs): string[] {
  const graph = graphOf(figma)
  const node = graph.getNode(nodeId)
  if (!node) return []
  const turn = turned(node, inputs)
  const space = spaced(node, inputs)
  if (!isEmptyObject(turn) && !takesTransform3d(node)) {
    throw new Error(`A ${node.type} has no 3D transform`)
  }
  if (!isEmptyObject(space) && !takesScene3d(node)) {
    throw new Error(`A ${node.type} has no perspective; only frames, components, and instances do`)
  }
  const changes = { ...turn, ...space }
  if (!isEmptyObject(changes)) applyLayerChanges(graph, nodeId, changes, figma.groupFitOptions)
  return Object.keys(changes)
}
