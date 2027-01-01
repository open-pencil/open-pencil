import type {
  Scene3dMixin,
  Transform3d as FigmaTransform3d,
  Transform3dMixin
} from '@figma/plugin-typings/plugin-api-standalone'
import * as v from 'valibot'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  sceneOrNone,
  transformOriginOrCentre,
  type Transform3d,
  type TransformOrigin
} from '@open-pencil/scene-graph/transform3d'

import {
  raw,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import { finiteNumberSchema } from '#core/figma-api/schema'
import { parseFigma } from '#core/figma-api/validation'

/** The layers Figma's typings give a 3D transform; sections, sets, and FigJam's own have none. */
const TURNING_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'GROUP',
  'COMPONENT',
  'INSTANCE',
  'BOOLEAN_OPERATION',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'LINE',
  'VECTOR',
  'TEXT',
  'SHAPE_WITH_TEXT',
  'SLIDE'
] satisfies SceneNode['type'][])

/** The layers that give the ones in them a space to turn in. */
const SCENE_TYPES: ReadonlySet<SceneNode['type']> = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])

const settings = {
  backfaceVisible: v.optional(v.boolean(), true),
  visible: v.optional(v.boolean(), true)
}

/** Figma reads a `FREEFORM` transform, which an import makes, and takes none (live). */
const transform3dSchema = v.variant('type', [
  v.strictObject({ type: v.literal('NONE') }),
  v.strictObject({
    type: v.literal('FIXED_ORDER'),
    translateZ: finiteNumberSchema,
    rotateX: finiteNumberSchema,
    rotateY: finiteNumberSchema,
    rotateZ: finiteNumberSchema,
    ...settings
  })
])

const originAxisSchema = v.strictObject({
  unit: v.picklist(['PERCENT', 'PIXELS']),
  value: finiteNumberSchema
})
const transformOriginSchema = v.strictObject({ x: originAxisSchema, y: originAxisSchema })

const scene3dSchema = v.nullable(
  v.strictObject({
    perspective: finiteNumberSchema,
    preserve3d: v.boolean(),
    visible: v.optional(v.boolean(), true)
  })
)

const CENTRE: TransformOrigin = {
  x: { unit: 'PERCENT', value: 50 },
  y: { unit: 'PERCENT', value: 50 }
}

function readTransform(transform: Transform3d | null): FigmaTransform3d {
  if (!transform) return { type: 'NONE' }
  // Figma keeps the functions of an imported transform to itself.
  const { type, backfaceVisible, visible } = transform
  return type === 'FREEFORM' ? { type, backfaceVisible, visible } : { ...transform }
}

/**
 * Figma's `Transform3dMixin` and `Scene3dMixin`: how a layer turns out of the plane, the point it
 * turns about, and the space a frame, component, or instance gives the layers in it.
 */
export function installDepthAccessors(
  target: object,
  internals: NodeProxyInternals,
  type: SceneNode['type']
): void {
  if (TURNING_TYPES.has(type)) {
    Object.defineProperty(target, 'transform3d', {
      get(this: ProxyThis): Transform3dMixin['transform3d'] {
        return Object.freeze(readTransform(raw(this, internals).transform3d))
      },
      set(this: ProxyThis, value: unknown) {
        const parsed = parseFigma(transform3dSchema, value, 'set_transform3d', 'transform3d')
        updateNode(this, internals, { transform3d: parsed.type === 'NONE' ? null : parsed })
      }
    })
    Object.defineProperty(target, 'transformOrigin', {
      get(this: ProxyThis): Transform3dMixin['transformOrigin'] {
        return structuredClone(raw(this, internals).transformOrigin ?? CENTRE)
      },
      set(this: ProxyThis, value: unknown) {
        const origin = parseFigma(
          transformOriginSchema,
          value,
          'set_transformOrigin',
          'transformOrigin'
        )
        updateNode(this, internals, { transformOrigin: transformOriginOrCentre(origin) })
      }
    })
  }
  if (SCENE_TYPES.has(type)) {
    Object.defineProperty(target, 'scene3d', {
      get(this: ProxyThis): Scene3dMixin['scene3d'] {
        const scene = raw(this, internals).scene3d
        if (!scene) return null
        const { perspective, preserve3d, visible } = scene
        return Object.freeze({ perspective, preserve3d, visible })
      },
      set(this: ProxyThis, value: unknown) {
        const parsed = parseFigma(scene3dSchema, value, 'set_scene3d', 'scene3d')
        // Figma has no member for where the viewer looks from, and a new scene keeps the old one.
        const perspectiveOrigin = raw(this, internals).scene3d?.perspectiveOrigin ?? null
        updateNode(this, internals, {
          scene3d: parsed && sceneOrNone({ ...parsed, perspectiveOrigin })
        })
      }
    })
  }
}
