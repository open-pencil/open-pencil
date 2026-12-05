import type { Fill, NodeType, SceneNode, WindingRule } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { fitEnclosingGroups } from '@open-pencil/scene-graph/group-bounds'
import { listBindingsAfterEdit } from '@open-pencil/scene-graph/variables'

import { styleLinks } from './assets'
import { lookup } from './enums'
import {
  addSource,
  box,
  count,
  corners,
  mask,
  outlineMask,
  placement,
  styleCorners,
  styled,
  type Build
} from './fields'
import { joinNetworks, pointsNetwork, transformNetwork, windingRule } from './geometry'
import { applySmartLayout } from './layout/smart'
import { applyStackLayout } from './layout/stack'
import type { FileFormat, SketchLayer, SketchLayerOf } from './model'
import { color, solidPaint } from './style'
import { applyText } from './text'

type BooleanOperation = NonNullable<SceneNode['booleanOperation']>

/** Sketch's boolean operations; a layer that combines with none joins the path below it. */
const BOOLEAN_OPERATIONS = {
  [-1]: 'NONE',
  0: 'UNION',
  1: 'SUBTRACT',
  2: 'INTERSECT',
  3: 'EXCLUDE'
} as const satisfies Record<FileFormat.BooleanOperation, BooleanOperation | 'NONE'>

/** Style fields with `background` painted below the style's fills, their bindings moved along. */
function withBackground(
  style: Partial<SceneNode>,
  background: readonly Fill[]
): Partial<SceneNode> {
  if (background.length === 0) return style
  const fills = style.fills ?? []
  return {
    ...style,
    fills: [...background, ...fills],
    boundVariables: listBindingsAfterEdit(style.boundVariables ?? {}, 'fills', [
      ...background.map(() => null),
      ...fills.map((_, index) => index)
    ])
  }
}

/**
 * A node for `layer` with its style, and `background` below its fills. A shared style links only
 * when the final fields still match it.
 */
export function create(
  type: NodeType,
  layer: SketchLayer,
  parentId: string,
  build: Build,
  fields: Partial<SceneNode> = {},
  background: readonly Fill[] = []
): SceneNode {
  const { boundVariables, ...own } = fields
  const style = withBackground(styled(layer.style, layer.frame, build), background)
  const merged: Partial<SceneNode> = {
    ...placement(layer),
    ...style,
    ...mask(layer),
    ...own,
    ...outlineMask(layer)
  }
  // Fills that replace the style's, such as a text's run colour, drop the style's fill bindings.
  const styleBound: Record<string, string> = style.boundVariables ?? {}
  const styleBindings =
    merged.fills === style.fills
      ? styleBound
      : Object.fromEntries(
          Object.entries(styleBound).filter(([field]) => !field.startsWith('fills/'))
        )
  merged.boundVariables = { ...styleBindings, ...boundVariables }
  const node = build.graph.createNode(type, parentId, {
    ...merged,
    ...styleLinks(build.assets, layer.sharedStyleID, merged)
  })
  addSource(build, layer.do_objectID, node.id)
  return node
}

function path(
  layer: SketchLayerOf<'shapePath' | 'rectangle' | 'oval' | 'star' | 'polygon' | 'triangle'>,
  parentId: string,
  build: Build
): SceneNode {
  const network = pointsNetwork(
    layer.points,
    layer.isClosed,
    layer.frame,
    windingRule(layer.style?.windingRule)
  )
  return create('VECTOR', layer, parentId, build, { vectorNetwork: network })
}

function rectangle(layer: SketchLayerOf<'rectangle'>, parentId: string, build: Build): SceneNode {
  if (layer.edited) return path(layer, parentId, build)
  return create('RECTANGLE', layer, parentId, build, rectangleCorners(layer))
}

/**
 * A rectangle's corners: a 2025 style's, else its four points' from the top left, else the single
 * radius older files keep.
 */
function rectangleCorners(layer: SketchLayerOf<'rectangle'>): Partial<SceneNode> {
  if (layer.style?.corners) return styleCorners(layer.style)
  const pointRadii = layer.points.map((point) => point.cornerRadius)
  if (pointRadii.length === 4) return corners(pointRadii)
  return corners([layer.fixedRadius, layer.fixedRadius, layer.fixedRadius, layer.fixedRadius])
}

function bitmap(layer: SketchLayerOf<'bitmap'>, parentId: string, build: Build): SceneNode | null {
  const hash = build.images.hash(layer.image)
  // A bitmap's fills tint its pixels, which no paint here does; it draws untinted.
  const image = hash
    ? [
        {
          type: 'IMAGE' as const,
          color: color(undefined),
          opacity: 1,
          visible: true,
          imageHash: hash,
          imageScaleMode: 'CROP' as const,
          imageTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
        }
      ]
    : []
  return create('RECTANGLE', layer, parentId, build, {
    fills: image,
    ...corners([
      layer.topLeftCornerRadius ?? 0,
      layer.topRightCornerRadius ?? 0,
      layer.bottomRightCornerRadius ?? 0,
      layer.bottomLeftCornerRadius ?? 0
    ])
  })
}

/**
 * An artboard, a symbol's source, or a 2025 frame: a frame that clips unless told not to. A
 * symbol's source is a component its instances copy, its background its first fill.
 */
export function frame(
  layer: SketchLayerOf<'artboard' | 'symbolMaster' | 'group'>,
  parentId: string,
  build: Build
): SceneNode {
  // Read as a fill reads, since format 182 keeps the background among the fills.
  const background: Fill[] =
    'hasBackgroundColor' in layer && layer.hasBackgroundColor
      ? [{ ...solidPaint(layer.backgroundColor), blendMode: 'NORMAL' }]
      : []
  const isSymbol = layer._class === 'symbolMaster'
  if (isSymbol) build.masters.set(layer.symbolID, layer)
  const node = create(
    isSymbol ? 'COMPONENT' : 'FRAME',
    layer,
    parentId,
    build,
    { clipsContent: layer.clippingBehavior !== 2, ...styleCorners(layer.style) },
    background
  )
  if (isSymbol) build.components.set(layer.symbolID, node.id)
  createChildren(layer.layers, node.id, build)
  const smart = smartLayoutOf(layer)
  if (smart) applySmartLayout(build, node, smart)
  const layout = layer.groupLayout
  if (layout?._class === 'MSImmutableFlexGroupLayout') applyStackLayout(build, node, layer, layout)
  return node
}

/** The Smart Layout a group or symbol lays its layers out by, if any. */
function smartLayoutOf(
  layer: SketchLayerOf<'artboard' | 'symbolMaster' | 'group'>
): FileFormat.InferredGroupLayout | undefined {
  const layout = layer.groupLayout
  return layout?._class === 'MSImmutableInferredGroupLayout' ? layout : undefined
}

type ShapeLayer = SketchLayerOf<
  'shapePath' | 'rectangle' | 'oval' | 'star' | 'polygon' | 'triangle'
>

function isShape(layer: SketchLayer): layer is ShapeLayer {
  return (
    layer._class === 'shapePath' ||
    layer._class === 'rectangle' ||
    layer._class === 'oval' ||
    layer._class === 'star' ||
    layer._class === 'polygon' ||
    layer._class === 'triangle'
  )
}

/** A shape's outline in its parent's space. */
function shapeNetwork(layer: ShapeLayer, rule: WindingRule) {
  const own = pointsNetwork(layer.points, layer.isClosed, layer.frame, rule)
  return transformNetwork(own, getNodeLocalMatrix({ type: 'VECTOR', ...box(layer) }))
}

/** Shapes joined into one path, which Sketch draws for shapes that combine with no operation. */
interface Joined {
  shapes: ShapeLayer[]
}

type Plan = { operation: BooleanOperation; items: (SketchLayer | Joined | Plan)[] }

/**
 * A shape group's layers combine in order: each one with what the ones below it made, by its own
 * operation. Shapes that combine with none join the path below them while nothing else has
 * combined yet, and are filled together by the group's winding rule; after an operation, none adds
 * the shape as a union does. Runs of one operation share a boolean, and a change of operation wraps
 * what came before.
 */
function shapePlan(layers: readonly SketchLayer[]): Plan {
  let plan: Plan = { operation: 'UNION', items: layers.slice(0, 1) }
  let combined = false
  for (const child of layers.slice(1)) {
    const only = plan.items.length === 1 ? plan.items.at(0) : undefined
    const combines = lookup<FileFormat.BooleanOperation, BooleanOperation | 'NONE'>(
      BOOLEAN_OPERATIONS,
      child.booleanOperation,
      'UNION'
    )
    if (combines === 'NONE' && !combined && only && isShape(child)) {
      if ('shapes' in only) only.shapes.push(child)
      else if ('_class' in only && isShape(only)) plan.items = [{ shapes: [only, child] }]
      else plan.items.push(child)
      continue
    }
    const operation = combines === 'NONE' ? 'UNION' : combines
    plan =
      !combined || operation === plan.operation
        ? { operation, items: [...plan.items, child] }
        : { operation, items: [plan, child] }
    combined = true
  }
  return plan
}

function joinedNetwork(joined: Joined, rule: WindingRule) {
  return joinNetworks(
    joined.shapes.map((shape) => shapeNetwork(shape, rule)),
    rule
  )
}

function shapeGroup(layer: SketchLayerOf<'shapeGroup'>, parentId: string, build: Build): SceneNode {
  const rule = windingRule(layer.style?.windingRule)
  const plan = shapePlan(layer.layers)
  const only = plan.items.length === 1 ? plan.items.at(0) : undefined
  if (only && 'shapes' in only) {
    return create('VECTOR', layer, parentId, build, { vectorNetwork: joinedNetwork(only, rule) })
  }
  const root = create('BOOLEAN_OPERATION', layer, parentId, build, {
    booleanOperation: plan.operation
  })
  const { width, height } = layer.frame
  const createPlan = (items: Plan['items'], into: string) => {
    for (const item of items) {
      if ('_class' in item) {
        createLayer(item, into, build)
      } else if ('shapes' in item) {
        build.graph.createNode('VECTOR', into, {
          name: item.shapes[0].name,
          width,
          height,
          vectorNetwork: joinedNetwork(item, rule)
        })
      } else {
        const inner = build.graph.createNode('BOOLEAN_OPERATION', into, {
          name: 'Boolean',
          booleanOperation: item.operation
        })
        build.fitted.push(inner.id)
        createPlan(item.items, inner.id)
      }
    }
  }
  createPlan(plan.items, root.id)
  return root
}

function group(layer: SketchLayerOf<'group'>, parentId: string, build: Build): SceneNode {
  if (layer.groupBehavior === 1) return frame(layer, parentId, build)
  const smart = smartLayoutOf(layer)
  // Only a frame lays its layers out here, so a Smart Layout group is one that does not clip.
  const node = create(smart ? 'FRAME' : 'GROUP', layer, parentId, build, { clipsContent: false })
  createChildren(layer.layers, node.id, build)
  if (smart) applySmartLayout(build, node, smart)
  return node
}

export function createLayer(layer: SketchLayer, parentId: string, build: Build): SceneNode | null {
  switch (layer._class) {
    case 'group':
      return group(layer, parentId, build)
    case 'artboard':
    case 'symbolMaster':
      return frame(layer, parentId, build)
    case 'shapeGroup':
      return shapeGroup(layer, parentId, build)
    case 'rectangle':
      return rectangle(layer, parentId, build)
    case 'oval':
      return layer.edited ? path(layer, parentId, build) : create('ELLIPSE', layer, parentId, build)
    case 'shapePath':
    case 'star':
    case 'polygon':
    case 'triangle':
      return path(layer, parentId, build)
    case 'text': {
      const fields: Partial<SceneNode> = {}
      applyText(fields, layer, build.fonts, build.assets.variables)
      return create('TEXT', layer, parentId, build, fields)
    }
    case 'bitmap':
      return bitmap(layer, parentId, build)
    case 'symbolInstance': {
      // Stands in for the instance until its symbol and the instances inside it are read.
      const standIn = build.graph.createNode('FRAME', parentId, { ...placement(layer), fills: [] })
      build.pending.set(standIn.id, layer)
      return standIn
    }
    case 'slice':
    case 'MSImmutableHotspotLayer':
      // Export regions and prototype hotspots draw nothing.
      return null
    default:
      count(build, layer._class)
      return null
  }
}

/**
 * A container's layers, bottom first. A mask clips the layers above it until one breaks the chain
 * or the next mask starts; a chain that ends before the container does is grouped, since a mask
 * here clips everything above it.
 */
export function createChildren(layers: readonly SketchLayer[], parentId: string, build: Build) {
  for (let index = 0; index < layers.length; index++) {
    const layer = layers[index]
    if (!layer.hasClippingMask) {
      createLayer(layer, parentId, build)
      continue
    }
    let end = index + 1
    while (end < layers.length && !layers[end].shouldBreakMaskChain && !layers[end].hasClippingMask)
      end++
    const into =
      end === layers.length
        ? parentId
        : build.graph.createNode('GROUP', parentId, { name: layer.name }).id
    if (into !== parentId) build.fitted.push(into)
    createMask(layer, into, build)
    for (const masked of layers.slice(index + 1, end)) createLayer(masked, into, build)
    index = end - 1
  }
}

/**
 * A Sketch mask also draws its own fills and borders beneath what it clips, which a mask here does
 * not; a mask that paints is drawn once as a layer and once as the mask.
 */
function createMask(layer: SketchLayer, parentId: string, build: Build) {
  const paints = [...(layer.style?.fills ?? []), ...(layer.style?.borders ?? [])]
  if (paints.some((paint) => paint.isEnabled)) {
    createLayer({ ...layer, hasClippingMask: false }, parentId, build)
  }
  createLayer(layer, parentId, build)
}

/** Fits the groups and booleans the reader added to their layers, innermost first. */
export function fitAddedContainers(build: Build) {
  for (const id of build.fitted.toReversed()) fitEnclosingGroups(build.graph, [id])
}
