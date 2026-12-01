import { isEqual } from 'es-toolkit'

import type { Fill, SceneGraph, SceneNode, VectorNetwork } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { copyEffects, copyFills, copyStrokes } from '@open-pencil/scene-graph/copy'
import { isGradientFill } from '@open-pencil/scene-graph/gradient'
import { imageFillMatrix, imageSize, imageTransformOnLayer } from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'
import { mergeVectorNetworks } from '@open-pencil/scene-graph/vector-network'

import { canContainFlattenableChildren, flattenSourcePath, placedPath } from './boolean'
import { pathBounds, pathToNetwork } from './paths/network'
import type { SkiaRenderer } from './renderer/skia'
import { textOutlinePieces, type PaintedPath } from './text/outlines/glyphs'

/** The stroke a flattened vector takes from its topmost shape. */
type StrokeFields =
  | 'strokes'
  | 'strokeWeight'
  | 'strokeAlign'
  | 'strokeCap'
  | 'strokeJoin'
  | 'strokeMiterLimit'
  | 'dashPattern'

/** The look a flattened vector takes from its topmost shape. */
type LookFields = 'opacity' | 'blendMode' | 'effects'

export type VectorFlattenProps = Pick<
  SceneNode,
  'name' | 'x' | 'y' | 'width' | 'height' | 'fills' | 'vectorNetwork' | StrokeFields | LookFields
>

/** A shape Flatten takes, and where it sits in the flattened layers' parent. */
interface FlattenLeaf {
  node: SceneNode
  matrix: number[]
}

/**
 * The shapes Flatten takes from `nodes`, bottom first: a frame, group, component or instance
 * gives its visible children, never its own paint (live-verified).
 */
function flattenLeaves(graph: SceneGraph, nodes: SceneNode[]): FlattenLeaf[] {
  const leaves: FlattenLeaf[] = []
  const visit = (node: SceneNode, parent: number[]) => {
    const matrix = Matrix.multiply(parent, getNodeLocalMatrix(node))
    if (!canContainFlattenableChildren(node)) {
      leaves.push({ node, matrix })
      return
    }
    for (const childId of node.childIds) {
      const child = graph.getNode(childId)
      if (child?.visible) visit(child, matrix)
    }
  }
  for (const node of nodes) visit(node, Matrix.identity())
  return leaves
}

/**
 * Layers in one parent in the order they are drawn: Flatten stacks their regions so, whatever the
 * selection's. Layers from several parents, which the Plugin API allows, keep the caller's order.
 */
function inDrawOrder(graph: SceneGraph, nodes: SceneNode[]): SceneNode[] {
  const parentId = nodes[0]?.parentId
  const parent = parentId ? graph.getNode(parentId) : undefined
  if (!parent || nodes.some((node) => node.parentId !== parentId)) return nodes
  return nodes.toSorted((a, b) => parent.childIds.indexOf(a.id) - parent.childIds.indexOf(b.id))
}

/**
 * The parts Flatten takes a shape as: text glyph by glyph, each in the fills of its character,
 * with its underlines and strikethroughs; anything else whole, in its fills.
 */
function flattenPieces(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode
): PaintedPath[] | null {
  if (node.type === 'TEXT') return textOutlinePieces(renderer, node)
  const path = flattenSourcePath(renderer, node, graph)
  return path ? [{ path, fills: node.fills }] : null
}

/**
 * The vector Flatten makes of `nodes`, as Figma's does (live-verified): each shape's own geometry,
 * its regions filled with its fills, and the topmost shape's stroke, opacity, blend mode, and
 * effects. Shapes that all fill alike leave their regions to the layer's fills. It is named after
 * the shape when there is one, and "Vector" when there are several.
 */
export function flattenNodesToVectorProps(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  nodes: SceneNode[]
): VectorFlattenProps | null {
  const leaves = flattenLeaves(graph, inDrawOrder(graph, nodes))
  const placed: (PaintedPath & { leaf: FlattenLeaf })[] = []
  try {
    for (const leaf of leaves) {
      const pieces = flattenPieces(renderer, graph, leaf.node)
      if (!pieces) return null
      for (const { path, fills } of pieces) {
        placed.push({ path: placedPath(renderer, path, leaf.matrix), fills, leaf })
        path.delete()
      }
    }
    const drawn = placed.filter(({ path }) => !path.isEmpty())
    const box = pathBounds(drawn.map(({ path }) => path))
    const topLeaf = leaves.at(-1)
    if (!box || !topLeaf) return null
    const top = topLeaf.node
    const networks = drawn.map(({ path, fills, leaf }) => ({
      fills: fillsOnVector(graph, fills, leaf, box),
      network: pathToNetwork(renderer, path, box)
    }))
    const filled = networks.filter(({ network }) => network.regions.length > 0)
    const alike = filled.every(({ fills }) => isEqual(fills, filled[0].fills))
    const vectorFills =
      (alike ? filled.at(0)?.fills : undefined) ?? fillsOnVector(graph, top.fills, topLeaf, box)
    return {
      name: leaves.length === 1 ? top.name : 'Vector',
      ...box,
      fills: copyFills(vectorFills),
      vectorNetwork: mergeVectorNetworks(
        networks.map(({ fills, network }) => (alike ? network : withRegionFills(network, fills)))
      ),
      ...topStroke(top),
      opacity: top.opacity,
      blendMode: top.blendMode,
      effects: copyEffects(top.effects)
    }
  } finally {
    for (const { path } of placed) path.delete()
  }
}

// Path bounds come from Skia in float32: 2^-20 of the coordinates' magnitude is a few float32 ulps.
const FLOAT32_SLACK = 2 ** -20

const POSITION_SLACK = 1e-6

function corners({ width, height }: Size): Vector[] {
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: 0, y: height },
    { x: width, y: height }
  ]
}

function isNear(a: Vector, b: Vector, slack: number): boolean {
  return Math.abs(a.x - b.x) <= slack && Math.abs(a.y - b.y) <= slack
}

function isLeafBox(box: Rect, node: SceneNode, vectorToNode: Mat3): boolean {
  const magnitude = Math.max(
    1,
    Math.abs(box.x),
    Math.abs(box.y),
    Math.abs(box.x + box.width),
    Math.abs(box.y + box.height)
  )
  const slack = magnitude * FLOAT32_SLACK
  const nodeCorners = corners(node)
  return corners(box).every((corner, index) =>
    isNear(Matrix.mapPoint(vectorToNode, corner), nodeCorners[index], slack)
  )
}

function fillsOnVector(graph: SceneGraph, fills: Fill[], leaf: FlattenLeaf, box: Rect): Fill[] {
  const { node, matrix } = leaf
  const parentToNode = Matrix.invert(matrix)
  if (!parentToNode || !(node.width > 0 && node.height > 0)) {
    return fills
  }
  const vectorToNode = Matrix.multiply(parentToNode, Matrix.translated(box.x, box.y))
  if (isLeafBox(box, node, vectorToNode)) {
    return fills
  }
  const vectorUnitToNodeUnit = Matrix.multiply(
    Matrix.scaled(1 / node.width, 1 / node.height),
    vectorToNode,
    Matrix.scaled(box.width, box.height)
  )
  return fills.map((fill) => {
    if (isGradientFill(fill.type) && fill.gradientTransform) {
      return {
        ...fill,
        gradientTransform: Matrix.toAffine(
          Matrix.multiply(Matrix.fromAffine(fill.gradientTransform), vectorUnitToNodeUnit)
        )
      }
    }
    if (fill.type === 'IMAGE' && fill.imageScaleMode !== 'TILE') {
      return imageFillOnVector(graph, fill, node, box, vectorToNode)
    }
    return fill
  })
}

function imageFillOnVector(
  graph: SceneGraph,
  fill: Fill,
  node: SceneNode,
  box: Rect,
  vectorToNode: Mat3
): Fill {
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  const size = bytes ? imageSize(bytes) : null
  if (!size || (fill.imageScaleMode === 'FIT' && !fitLeavesNoClearBands(fill, node, size))) {
    return fill
  }
  const imageTransform = imageTransformOnLayer(
    fill,
    node,
    box,
    vectorToNode,
    size.width,
    size.height
  )
  if (!imageTransform) {
    return fill
  }
  return { ...fill, imageScaleMode: 'CROP', imageTransform, imageRotation: 0 }
}

// The renderer samples a crop past the image's edge with Clamp, Fit with Decal (clear bands).
function fitLeavesNoClearBands(fill: Fill, node: SceneNode, size: Size): boolean {
  const nodeToImage = Matrix.invert(imageFillMatrix(fill, node, size.width, size.height))
  if (!nodeToImage) {
    return false
  }
  return corners(node).every((corner) => {
    const { x, y } = Matrix.mapPoint(nodeToImage, corner)
    return (
      x >= -POSITION_SLACK &&
      y >= -POSITION_SLACK &&
      x <= size.width + POSITION_SLACK &&
      y <= size.height + POSITION_SLACK
    )
  })
}

/** `network` with every region filled with `fills`. */
function withRegionFills(network: VectorNetwork, fills: Fill[]): VectorNetwork {
  return {
    ...network,
    regions: network.regions.map((region) => ({ ...region, fills: copyFills(fills) }))
  }
}

function topStroke(node: SceneNode): Pick<SceneNode, StrokeFields> {
  return {
    strokes: copyStrokes(node.strokes),
    strokeWeight: node.strokeWeight,
    strokeAlign: node.strokeAlign,
    strokeCap: node.strokeCap,
    strokeJoin: node.strokeJoin,
    strokeMiterLimit: node.strokeMiterLimit,
    dashPattern: [...node.dashPattern]
  }
}
