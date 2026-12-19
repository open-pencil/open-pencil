import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { TRANSFORM_FIELDS as NODE_TRANSFORM_FIELDS } from '@open-pencil/scene-graph/fields'
import { visualBoundsToRect } from '@open-pencil/scene-graph/geometry'
import {
  fitPlacedBooleans,
  graphFitOptions,
  type GroupFitOptions
} from '@open-pencil/scene-graph/group-bounds'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { recapturedAspectRatio } from '@open-pencil/scene-graph/layout'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import { FITTED_CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  computeConstrainedResizeChanges,
  createResizeSnapshot,
  resizedGeometryChanges,
  type ResizeSnapshot
} from '@open-pencil/scene-graph/resize'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import {
  ownsSlotContent,
  prepareSizeEdit,
  slotPropertyId,
  slotScope,
  takesOwnSize
} from '@open-pencil/scene-graph/slots'
import { renameChanges } from '@open-pencil/scene-graph/text'

import { assertNodeEditable } from '#core/editor/capabilities'
import {
  prepareFollowedFieldEdit,
  fitGroupsAround,
  hostFitOptions,
  nodeId,
  raw,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import type { FigmaNodeType } from '#core/figma-api/members'
import { flushPendingLayout, flushPendingLayoutBefore } from '#core/figma-api/pending-layout'
import type { FigmaNodeProxy, NodeProxyHost } from '#core/figma-api/proxy'
import { atLeast, finiteNumber, transformSchema } from '#core/figma-api/schema'
import {
  containerTransform,
  setContainerTransform,
  withFigmaRotation,
  withOrigin
} from '#core/figma-api/transform'
import type { FigmaTransform } from '#core/figma-api/types'
import { parseFigma } from '#core/figma-api/validation'
import { syncVariantName } from '#core/figma-api/variants'
import { figmaRotation } from '#core/geometry/figma'
import { absoluteRenderBounds } from '#core/geometry/render-bounds'
import { restoredHuggedSize } from '#core/layout/apply'

const TRANSFORM_FIELDS: ReadonlySet<string> = new Set(NODE_TRANSFORM_FIELDS)

function assertEditable(target: ProxyThis, internals: NodeProxyInternals): void {
  assertNodeEditable(graphOf(target), nodeId(target, internals))
}

function preservesRawTransform(node: SceneNode): boolean {
  return !node.source.editedFields.some((field) => TRANSFORM_FIELDS.has(field))
}

function cleanTransformValue(value: number): number {
  if (Math.abs(value) < 1e-12) return 0
  const nearestInteger = Math.round(value)
  return Math.abs(value - nearestInteger) < 1e-12 ? nearestInteger : value
}

function figmaTransform(matrix: number[]): FigmaTransform {
  return [
    [
      cleanTransformValue(matrix[0]),
      cleanTransformValue(matrix[1]),
      cleanTransformValue(matrix[2])
    ],
    [cleanTransformValue(matrix[3]), cleanTransformValue(matrix[4]), cleanTransformValue(matrix[5])]
  ]
}

function inGroup(node: SceneNode, scene: SceneGraph): boolean {
  const parent = node.parentId ? scene.getNode(node.parentId) : undefined
  return parent !== undefined && FITTED_CONTAINER_TYPES.has(parent.type)
}

/**
 * Moves, turns, or resizes a node as Figma's plugin API does: its transform into its container
 * keeps whatever `change` leaves of it, so the top-left corner stays put unless moved, and the
 * groups around it refit.
 */
function setTransform(
  target: ProxyThis,
  internals: NodeProxyInternals,
  change: (matrix: Mat3) => Mat3
) {
  assertEditable(target, internals)
  const scene = graphOf(target)
  const node = raw(target, internals)
  // Placed against its frame as the script's edits leave it, as Figma lays them out as it runs.
  flushPendingLayoutBefore(scene, node)
  setContainerTransform(scene, node, change(containerTransform(node, scene)))
  fitGroupsAround(scene, node.parentId, hostFitOptions(target, internals))
}

/** A node's type as Figma's plugin API names it (`FigmaNodeType`). */
export function figmaNodeType(graph: SceneGraph, node: SceneNode): FigmaNodeType {
  if (node.id === graph.rootId) return 'DOCUMENT'
  if (slotPropertyId(node)) return 'SLOT'
  return node.type === 'CANVAS' ? 'PAGE' : node.type
}

export function installBasicNodeProxyAccessors(
  prototype: object,
  internals: NodeProxyInternals
): void {
  Object.defineProperties(prototype, {
    id: {
      get(this: ProxyThis): string {
        return nodeId(this, internals)
      }
    },
    type: {
      get(this: ProxyThis): FigmaNodeType {
        return figmaNodeType(graphOf(this), raw(this, internals))
      }
    },
    name: {
      get(this: ProxyThis): string {
        return raw(this, internals).name
      },
      set(this: ProxyThis, value: unknown) {
        const name = parseFigma(v.string(), value, 'set_name', 'name')
        // Naming a text layer stops its name following its text, as Figma's setter does.
        updateNode(this, internals, renameChanges(raw(this, internals), name))
        // A variant's name holds its values, which the set's value lists follow.
        syncVariantName(graphOf(this), raw(this, internals))
      }
    },
    removed: {
      get(this: ProxyThis): boolean {
        return !graphOf(this).getNode(nodeId(this, internals))
      }
    },
    // Figma places a node by its top-left corner in its container, wherever rotation takes it.
    x: {
      get(this: ProxyThis): number {
        flushPendingLayout(graphOf(this))
        return containerTransform(raw(this, internals), graphOf(this))[2]
      },
      set(this: ProxyThis, value: unknown) {
        const x = finiteNumber(value, 'x')
        prepareFollowedFieldEdit(graphOf(this), raw(this, internals), 'x', 'relative-transform')
        setTransform(this, internals, (matrix) => withOrigin(matrix, x, matrix[5]))
      }
    },
    y: {
      get(this: ProxyThis): number {
        flushPendingLayout(graphOf(this))
        return containerTransform(raw(this, internals), graphOf(this))[5]
      },
      set(this: ProxyThis, value: unknown) {
        const y = finiteNumber(value, 'y')
        prepareFollowedFieldEdit(graphOf(this), raw(this, internals), 'y', 'relative-transform')
        setTransform(this, internals, (matrix) => withOrigin(matrix, matrix[2], y))
      }
    },
    width: {
      get(this: ProxyThis): number {
        flushPendingLayout(graphOf(this))
        return raw(this, internals).width
      }
    },
    height: {
      get(this: ProxyThis): number {
        flushPendingLayout(graphOf(this))
        return raw(this, internals).height
      }
    },
    rotation: {
      get(this: ProxyThis): number {
        const node = raw(this, internals)
        const sourceTransform = node.source.fig.rawTransform
        if (sourceTransform && preservesRawTransform(node)) {
          return Math.atan2(-sourceTransform.m10, sourceTransform.m00) * (180 / Math.PI)
        }
        return figmaRotation(containerTransform(node, graphOf(this)))
      },
      // Figma turns a node counterclockwise about its top-left corner.
      set(this: ProxyThis, value: unknown) {
        const rotation = finiteNumber(value, 'rotation')
        prepareFollowedFieldEdit(
          graphOf(this),
          raw(this, internals),
          'rotation',
          'relative-transform'
        )
        setTransform(this, internals, (matrix) => withFigmaRotation(matrix, rotation))
      }
    },
    relativeTransform: {
      get(this: ProxyThis): FigmaTransform {
        const scene = graphOf(this)
        flushPendingLayout(scene)
        const node = raw(this, internals)
        // Children of groups report a transform into the container, as Figma does.
        if (inGroup(node, scene)) return figmaTransform(containerTransform(node, scene))
        const sourceTransform = node.source.fig.rawTransform
        if (sourceTransform && preservesRawTransform(node)) {
          return figmaTransform([
            sourceTransform.m00,
            sourceTransform.m01,
            sourceTransform.m02,
            sourceTransform.m10,
            sourceTransform.m11,
            sourceTransform.m12
          ])
        }
        return figmaTransform(containerTransform(node, scene))
      },
      set(this: ProxyThis, value: unknown) {
        // Figma takes each row, and the pair, as an array or as an object keyed by index.
        const rows = parseFigma(
          transformSchema,
          value,
          'set_relativeTransform',
          'relativeTransform'
        )
        prepareFollowedFieldEdit(
          graphOf(this),
          raw(this, internals),
          'relativeTransform',
          'relative-transform'
        )
        const [first, second] = [rows[0], rows[1]]
        setTransform(this, internals, () => [
          first[0],
          first[1],
          first[2],
          second[0],
          second[1],
          second[2],
          0,
          0,
          1
        ])
      }
    },
    absoluteTransform: {
      get(this: ProxyThis): FigmaTransform {
        flushPendingLayout(graphOf(this))
        return figmaTransform(getWorldMatrix(raw(this, internals), graphOf(this)))
      }
    },
    absoluteBoundingBox: {
      get(this: ProxyThis): Rect {
        flushPendingLayout(graphOf(this))
        return getAxisAlignedWorldBounds(raw(this, internals), graphOf(this))
      }
    },
    absoluteRenderBounds: {
      get(this: ProxyThis): Rect | null {
        flushPendingLayout(graphOf(this))
        const bounds = absoluteRenderBounds(graphOf(this), raw(this, internals))
        return bounds && visualBoundsToRect(bounds)
      }
    }
  })

  Object.assign(prototype, {
    // A resized node keeps its top-left corner, as Figma's does, though it turns about its center.
    // The groups around it refit once, after the corner is back in place.
    resize(this: ProxyThis, width: number, height: number): void {
      resizeNode(this, internals, width, height, true)
    },
    resizeWithoutConstraints(this: ProxyThis, width: number, height: number): void {
      resizeNode(this, internals, width, height, false)
    },
    rescale(this: ProxyThis, value: unknown): void {
      const scale = finiteNumber(value, 'scale', 'rescale')
      assertEditable(this, internals)
      const scene = graphOf(this)
      const node = raw(this, internals)
      flushPendingLayoutBefore(scene, node, { placesChildren: true })
      if (!takesOwnSize(scene, node))
        throw new Error('This property cannot be overridden in an instance: size')
      // Figma claims a default slot for a nested instance in it, and leaves the instance's size.
      const defaultInstance = node.type === 'INSTANCE' && !ownsSlotAround(scene, node)
      prepareSizeEdit(scene, node)
      if (defaultInstance) return
      rescaleNodeTree(scene, node.id, scale)
      // Its Hug frames' constrained layers are scaled with them, so the next hug moves them from the
      // scaled size, not again from the size they had before.
      for (const scaled of [node, ...descendants(scene, node)]) {
        const current = scene.getNode(scaled.id)
        if (current) restoredHuggedSize(current)
      }
    },
    getTopLevelFrame(this: ProxyThis): FigmaNodeProxy | undefined {
      const top = topLevelFrame(graphOf(this), raw(this, internals))
      return top ? (this[internals.api] as NodeProxyHost).wrapNode(top.id) : undefined
    }
  })
}

/** The layers `getTopLevelFrame` can return; a shape or boolean is never one. */
const TOP_LEVEL_FRAME_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

/**
 * The container a layer sits in at the top of its page or section: the nearest of the layer and
 * its ancestors that is a frame, group, section, component, or instance directly under a page or
 * section. A shape directly on a page has none (Figma desktop 126).
 */
function topLevelFrame(scene: SceneGraph, node: SceneNode): SceneNode | undefined {
  return scene.closest(node.id, (current) => {
    const parent = current.parentId ? scene.getNode(current.parentId) : undefined
    const topLevel = parent?.type === 'CANVAS' || parent?.type === 'SECTION'
    return topLevel && TOP_LEVEL_FRAME_TYPES.has(current.type)
  })
}

/** Every layer below a node, which a resize may place by its constraints. */
function descendants(scene: SceneGraph, node: SceneNode): SceneNode[] {
  return scene.getChildren(node.id).flatMap((child) => [child, ...descendants(scene, child)])
}

/** Whether `node` sits in a slot its instance owns, rather than the component's default content. */
function ownsSlotAround(scene: SceneGraph, node: SceneNode): boolean {
  const scope = node.parentId ? slotScope(scene, node.parentId) : undefined
  return scope?.kind !== 'slot' || ownsSlotContent(scene, scope.frame, scope.propertyId)
}

/** The least size Figma's `resize` gives a side; `resizeWithoutConstraints` allows zero. */
const MIN_RESIZE = 0.0001

/**
 * The size a resize gives a node, as Figma's does: it refuses a side that is not a number or is
 * negative, and a vector cannot become 0×0. `resize` keeps the sides above zero, except a line's
 * height of zero, which is the height a line has.
 */
function resizedSize(
  node: SceneNode,
  width: number,
  height: number,
  constrained: boolean
): { width: number; height: number } {
  const method = constrained ? 'resize' : 'resizeWithoutConstraints'
  for (const [property, value] of [
    ['width', width],
    ['height', height]
  ] as const) {
    parseFigma(atLeast(0), value, method, property)
  }
  if (node.type === 'VECTOR' && width === 0 && height === 0)
    throw new Error('Cannot set width and height of vector node to zero')
  if (!constrained) return { width, height }
  return {
    width: Math.max(width, MIN_RESIZE),
    height: node.type === 'LINE' && height === 0 ? 0 : Math.max(height, MIN_RESIZE)
  }
}

interface ChangedSides {
  width: boolean
  height: boolean
}

/** Auto layout given a new size on an axis stops hugging along it, as in Figma; the other keeps on. */
function resizedLayoutSizing(node: SceneNode, changed: ChangedSides): Partial<SceneNode> {
  if (node.layoutMode !== 'HORIZONTAL' && node.layoutMode !== 'VERTICAL') return {}
  const row = node.layoutMode === 'HORIZONTAL'
  const sizing: Partial<SceneNode> = {}
  if ((row ? changed.width : changed.height) && node.primaryAxisSizing !== 'FIXED')
    sizing.primaryAxisSizing = 'FIXED'
  if ((row ? changed.height : changed.width) && node.counterAxisSizing !== 'FIXED')
    sizing.counterAxisSizing = 'FIXED'
  return sizing
}

/** A new size on an axis replaces a relative size there, which layout would otherwise restore. */
function resizedRelativeSizing(node: SceneNode, changed: ChangedSides): Partial<SceneNode> {
  const sizing: Partial<SceneNode> = {}
  if (changed.width && node.relativeWidth) sizing.relativeWidth = null
  if (changed.height && node.relativeHeight) sizing.relativeHeight = null
  return sizing
}

/**
 * How a text sizes itself after a resize, as in Figma: a new height fixes it, and a new width alone
 * leaves auto-width text sizing only its height.
 */
function resizedTextSizing(node: SceneNode, changed: ChangedSides): Partial<SceneNode> {
  if (node.type !== 'TEXT') return {}
  const mode = node.textAutoResize
  if (changed.height && (mode === 'HEIGHT' || mode === 'WIDTH_AND_HEIGHT'))
    return { textAutoResize: 'NONE' }
  if (changed.width && mode === 'WIDTH_AND_HEIGHT') return { textAutoResize: 'HEIGHT' }
  return {}
}

/**
 * Resizes a node keeping its top-left corner, as Figma's does, though it turns about its center.
 * `resize` places the layers inside by their constraints, as Figma's does, without making their
 * sizes overrides; `resizeWithoutConstraints` leaves them be, except in an instance. The groups around the node refit
 * once, after the corner is back in place.
 */
function resizeNode(
  target: ProxyThis,
  internals: NodeProxyInternals,
  requestedWidth: number,
  requestedHeight: number,
  constrained: boolean
): void {
  assertEditable(target, internals)
  const scene = graphOf(target)
  const node = raw(target, internals)
  // As for a move; a constrained resize also places the children from the node's own size.
  flushPendingLayoutBefore(scene, node, { placesChildren: constrained })
  const { width, height } = resizedSize(node, requestedWidth, requestedHeight, constrained)
  // Figma has no size for a layer inside an instance: the resize does nothing, and records nothing.
  if (!prepareSizeEdit(scene, node)) return
  const before = containerTransform(node, scene)
  const size = { width: node.width, height: node.height }
  // An instance's layers follow its constraints however it is resized, as in Figma.
  const placed =
    constrained || node.type === 'INSTANCE'
      ? new Map(descendants(scene, node).map((child) => [child.id, createResizeSnapshot(child)]))
      : new Map<string, ResizeSnapshot>()
  // The stroke keeps its weight, as in Figma: a saved outline goes where the stroke can draw again.
  const geometry = resizedGeometryChanges(node, size, width, height)
  // A locked ratio does not hold here; it takes the new size, as in Figma.
  const recaptured = recapturedAspectRatio(node, width, height)
  const changed = { width: width !== size.width, height: height !== size.height }
  const sizing = {
    ...resizedLayoutSizing(node, changed),
    ...resizedTextSizing(node, changed),
    ...resizedRelativeSizing(node, changed)
  }
  scene.updateNode(node.id, { width, height, ...geometry, ...recaptured, ...sizing })
  if (placed.size > 0 && size.width > 0 && size.height > 0) {
    const changes = computeConstrainedResizeChanges(scene, node.id, size, { width, height }, placed)
    for (const [id, change] of changes) scene.updateNode(id, change)
    refitPlacedBooleans(scene, placed, hostFitOptions(target, internals))
  }
  // A size the layer already has records nothing, as in Figma; a new one records both sides.
  recordInstanceOverride(scene, node.id, [
    ...(changed.width || changed.height ? ['width', 'height'] : []),
    ...Object.keys(geometry),
    ...Object.keys(recaptured),
    ...Object.keys(sizing)
  ])
  setTransform(target, internals, () => before)
}

/** Measures the booleans a resize placed once layout has sized the layers their operands hold. */
function refitPlacedBooleans(
  scene: SceneGraph,
  placed: ReadonlyMap<string, ResizeSnapshot>,
  options: GroupFitOptions
): void {
  const placesBoolean = [...placed.values()].some(({ type }) => type === 'BOOLEAN_OPERATION')
  const measured = graphFitOptions(scene, options)
  if (!measured.booleanBounds || !placesBoolean) {
    return
  }
  flushPendingLayout(scene)
  fitPlacedBooleans(scene, placed, measured)
}

export type { NodeProxyHost }
