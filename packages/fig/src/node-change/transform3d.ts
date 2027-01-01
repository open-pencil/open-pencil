// A record's 3D fields and the layer's, checked against what Figma desktop writes (live).
import type {
  KiwiMatrix4,
  KiwiNumber,
  KiwiScene3d,
  KiwiTransform3d,
  KiwiTransformFn,
  KiwiTransformOrigin,
  NodeChange
} from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  NO_PERSPECTIVE,
  scaledMatrix,
  sceneOrNone,
  transformOriginOrCentre,
  type Scene3d,
  type Transform3d,
  type Transform3dFunction,
  type TransformOrigin,
  type TransformOriginAxis
} from '@open-pencil/scene-graph/transform3d'

type DepthFields = Pick<SceneNode, 'transform3d' | 'transformOrigin' | 'scene3d'>

/** What a claim writes for a layer an instance turns back into the plane. */
export const FLAT_TRANSFORM_3D: KiwiTransform3d = {
  type: 'NONE',
  value: {},
  backfaceHidden: false,
  visible: true
}

/** What a claim writes for a layer an instance turns about its centre again. */
export const CENTRED_ORIGIN: KiwiTransformOrigin = {
  x: { value: 50, units: 'PERCENT' },
  y: { value: 50, units: 'PERCENT' }
}

/** A perspective origin nothing set, which Figma draws from the centre. */
const UNSET_ORIGIN: KiwiTransformOrigin = {
  x: { value: 0, units: 'RAW' },
  y: { value: 0, units: 'RAW' }
}

/** What a claim writes for an instance that gives up its component's scene. */
export const FLAT_SCENE_3D: KiwiScene3d = {
  perspective: NO_PERSPECTIVE,
  perspectiveOrigin: UNSET_ORIGIN,
  preserve3d: false,
  visible: true
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const MATRIX_KEYS = IDENTITY.map((_, index) => `m${Math.floor(index / 4)}${index % 4}`)

const finite = (value: number | undefined, fallback = 0): number =>
  value !== undefined && Number.isFinite(value) ? value : fallback
const degrees = (radians: number | undefined): number => (finite(radians) * 180) / Math.PI
const radians = (angle: number): number => (angle * Math.PI) / 180

function readFunction({ type, value }: KiwiTransformFn): Transform3dFunction[] {
  switch (type) {
    case 'MATRIX_3D': {
      const matrix = value?.matrix3d
      return [
        {
          type,
          matrix: MATRIX_KEYS.map((key, index) => finite(matrix?.[key], IDENTITY[index]))
        }
      ]
    }
    case 'PERSPECTIVE':
      return [{ type, distance: finite(value?.perspective) }]
    case 'TRANSLATE_Z':
      return [{ type, offset: finite(value?.translateValue) }]
    case 'ROTATE_X':
    case 'ROTATE_Y':
    case 'ROTATE_Z':
      return [{ type, angle: degrees(value?.rotateAngle) }]
    default:
      return []
  }
}

export function readTransform3d(record: KiwiTransform3d | undefined): Transform3d | null {
  const settings = {
    backfaceVisible: record?.backfaceHidden !== true,
    visible: record?.visible !== false
  }
  if (record?.type === 'FIXED_ORDER') {
    const fixed = record.value?.fixedOrderTransform3d
    return {
      type: 'FIXED_ORDER',
      translateZ: finite(fixed?.translateZ),
      rotateX: degrees(fixed?.rotateX),
      rotateY: degrees(fixed?.rotateY),
      rotateZ: degrees(fixed?.rotateZ),
      ...settings
    }
  }
  if (record?.type !== 'FREEFORM') return null
  const functions = record.value?.transformFunctions ?? []
  return { type: 'FREEFORM', functions: functions.flatMap(readFunction), ...settings }
}

/** An axis of an origin: one without a unit is the centre, whatever its number (live). */
function readAxis(axis: KiwiNumber | undefined): TransformOriginAxis {
  return axis?.units === 'PIXELS' || axis?.units === 'PERCENT'
    ? { unit: axis.units, value: finite(axis.value) }
    : { unit: 'PERCENT', value: 50 }
}

export function readTransformOrigin(
  record: KiwiTransformOrigin | undefined
): TransformOrigin | null {
  return record ? transformOriginOrCentre({ x: readAxis(record.x), y: readAxis(record.y) }) : null
}

export function readScene3d(record: KiwiScene3d | undefined): Scene3d | null {
  if (!record) return null
  return sceneOrNone({
    perspective: finite(record.perspective, NO_PERSPECTIVE),
    perspectiveOrigin: readTransformOrigin(record.perspectiveOrigin),
    preserve3d: record.preserve3d === true,
    visible: record.visible !== false
  })
}

const matrixRecord = (matrix: readonly number[]): KiwiMatrix4 =>
  Object.fromEntries(MATRIX_KEYS.map((key, index) => [key, matrix[index]]))

function writeFunction(fn: Transform3dFunction): KiwiTransformFn {
  switch (fn.type) {
    case 'MATRIX_3D':
      return {
        type: fn.type,
        value: { matrix3d: matrixRecord(fn.matrix) }
      }
    case 'PERSPECTIVE':
      return { type: fn.type, value: { perspective: fn.distance } }
    case 'TRANSLATE_Z':
      return { type: fn.type, value: { translateValue: fn.offset } }
    default:
      return { type: fn.type, value: { rotateAngle: radians(fn.angle) } }
  }
}

function writeTransform3d(transform: Transform3d): KiwiTransform3d {
  const settings = { backfaceHidden: !transform.backfaceVisible, visible: transform.visible }
  if (transform.type === 'FREEFORM')
    return {
      type: transform.type,
      value: { transformFunctions: transform.functions.map(writeFunction) },
      ...settings
    }
  return {
    type: transform.type,
    value: {
      fixedOrderTransform3d: {
        // Figma writes none and draws none, whatever it holds: perspective is the container's.
        perspective: NO_PERSPECTIVE,
        translateZ: transform.translateZ,
        rotateX: radians(transform.rotateX),
        rotateY: radians(transform.rotateY),
        rotateZ: radians(transform.rotateZ)
      }
    },
    ...settings
  }
}

const writeAxis = ({ unit, value }: TransformOriginAxis): KiwiNumber => ({ value, units: unit })

const writeOrigin = ({ x, y }: TransformOrigin): KiwiTransformOrigin => ({
  x: writeAxis(x),
  y: writeAxis(y)
})

function writeScene3d(scene: Scene3d): KiwiScene3d {
  const { perspective, perspectiveOrigin, preserve3d, visible } = scene
  return {
    perspective,
    perspectiveOrigin: perspectiveOrigin ? writeOrigin(perspectiveOrigin) : UNSET_ORIGIN,
    preserve3d,
    visible
  }
}

/** The 3D fields of a layer's record, without the ones it leaves at their defaults. */
export function depthRecord(
  node: DepthFields
): Pick<NodeChange, 'transform3d' | 'transformOrigin' | 'scene3d'> {
  return {
    ...(node.transform3d && { transform3d: writeTransform3d(node.transform3d) }),
    ...(node.transformOrigin && { transformOrigin: writeOrigin(node.transformOrigin) }),
    ...(node.scene3d && { scene3d: writeScene3d(node.scene3d) })
  }
}

const times = (value: number | undefined, factor: number): number | undefined =>
  value === undefined ? undefined : value * factor

function scaledOrigin(origin: KiwiTransformOrigin, factor: number): KiwiTransformOrigin {
  const axis = (at: KiwiNumber | undefined) =>
    at?.units === 'PIXELS' ? { ...at, value: at.value * factor } : at
  return { ...origin, x: axis(origin.x), y: axis(origin.y) }
}

function scaledFn(fn: KiwiTransformFn, factor: number): KiwiTransformFn {
  const { value } = fn
  if (!value) return fn
  const matrix = value.matrix3d
  return {
    ...fn,
    value: {
      ...value,
      ...(matrix && {
        matrix3d: matrixRecord(
          scaledMatrix(
            MATRIX_KEYS.map((key) => matrix[key]),
            factor
          )
        )
      }),
      perspective: times(value.perspective, factor),
      translateValue: times(value.translateValue, factor)
    }
  }
}

/**
 * Multiplies the lengths of a record's 3D fields by an instance's scale: depths, perspectives,
 * and origins in pixels, as Figma does (live). Their angles stay as the file wrote them.
 */
export function scaleDepth(props: NodeChange, factor: number): void {
  const { transform3d, transformOrigin, scene3d } = props
  const value = transform3d?.value
  if (value) {
    const fixed = value.fixedOrderTransform3d
    props.transform3d = {
      ...transform3d,
      value: {
        ...value,
        ...(fixed && {
          fixedOrderTransform3d: { ...fixed, translateZ: times(fixed.translateZ, factor) }
        }),
        ...(value.transformFunctions && {
          transformFunctions: value.transformFunctions.map((fn) => scaledFn(fn, factor))
        })
      }
    }
  }
  if (transformOrigin) props.transformOrigin = scaledOrigin(transformOrigin, factor)
  if (!scene3d) return
  const { perspective = NO_PERSPECTIVE, perspectiveOrigin } = scene3d
  props.scene3d = {
    ...scene3d,
    perspective: perspective < 0 ? perspective : perspective * factor,
    ...(perspectiveOrigin && { perspectiveOrigin: scaledOrigin(perspectiveOrigin, factor) })
  }
}
