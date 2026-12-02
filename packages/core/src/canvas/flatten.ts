import { isEqual } from 'es-toolkit'

import type {
  Fill,
  GradientTransform,
  SceneGraph,
  SceneNode,
  VectorNetwork
} from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { copyEffects, copyFills, copyStrokes } from '@open-pencil/scene-graph/copy'
import { isGradientFill } from '@open-pencil/scene-graph/gradient'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'
import { hasRegionFills, mergeVectorNetworks } from '@open-pencil/scene-graph/vector-network'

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

function regionPieces(renderer: SkiaRenderer, node: SceneNode): PaintedPath[] | null {
  const network = node.type === 'VECTOR' ? node.vectorNetwork : null
  if (!network || !hasRegionFills(network)) {
    return null
  }
  const paths = renderer.getVectorPaths(node)
  if (!paths) {
    return null
  }
  return paths.map((path, index) => ({
    path: path.copy(),
    fills: network.regions.at(index)?.fills ?? node.fills
  }))
}

/**
 * The parts Flatten takes a shape as: text glyph by glyph, each in the fills of its character,
 * with its underlines and strikethroughs; a vector region by region when its regions fill apart;
 * anything else whole, in its fills.
 */
function flattenPieces(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode
): PaintedPath[] | null {
  if (node.type === 'TEXT') return textOutlinePieces(renderer, node)
  const regions = regionPieces(renderer, node)
  if (regions) {
    return regions
  }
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
      fills: fillsOnVector(fills, leaf, box),
      network: pathToNetwork(renderer, path, box)
    }))
    const filled = networks.filter(({ network }) => network.regions.length > 0)
    const alike = filled.every(({ fills }) => isEqual(fills, filled[0].fills))
    const vectorFills =
      (alike ? filled.at(0)?.fills : undefined) ?? fillsOnVector(top.fills, topLeaf, box)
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

// Path bounds come from Skia in float32: 2^-22 of the coordinates' magnitude is two float32 ulps.
const FLOAT32_SLACK = 2 ** -22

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

/**
 * `fills` of `leaf` with their transforms rewritten from the shape's box to the vector's `box`, as
 * Figma's Flatten rewrites them (live-verified: a shape at x 40 beside an empty one in an 80 × 40
 * vector gets `[[2, 0, -1], [0, 1, 0]]`). A gradient so stays where it was on the shape. An image
 * keeps its scale mode and takes the transform too, but only a crop draws by it: a Fill, Fit, or
 * Tile image is laid out over the whole vector, as in Figma. A shape that is the whole vector keeps
 * its paints untouched.
 */
function fillsOnVector(fills: Fill[], leaf: FlattenLeaf, box: Rect): Fill[] {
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
  const onVector = (transform: GradientTransform | undefined) =>
    Matrix.toAffine(
      Matrix.multiply(
        transform ? Matrix.fromAffine(transform) : Matrix.identity(),
        vectorUnitToNodeUnit
      )
    )
  return fills.map((fill) => {
    if (isGradientFill(fill.type) && fill.gradientTransform) {
      return { ...fill, gradientTransform: onVector(fill.gradientTransform) }
    }
    if (fill.type === 'IMAGE') return { ...fill, imageTransform: onVector(fill.imageTransform) }
    return fill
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
