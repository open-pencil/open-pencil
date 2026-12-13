import { omit } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'
import {
  centerGlyph,
  iconAlpha,
  iconGlyph,
  iconLayerName,
  isPlacedIconName,
  readIcon,
  readIconTint,
  tintPaint,
  withIcon,
  withIconTint,
  type Icon,
  type IconOptions,
  type IconPaint
} from '@open-pencil/scene-graph/icons'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'

import { createPlacedVector, vectorizedPathPaints } from '#core/vector/vectorize/placement'

import type { IconData, IconPath } from './types'

export interface PlaceIconOptions {
  size: number
  /** What `currentColor` paints become; paths with their own colors keep them. */
  color: Color
  /** Fields of the icon's frame, such as its position or name. */
  overrides?: Partial<SceneNode>
  /**
   * Record the icon's name on its frame, so it can be swapped and exported as that icon. Off for
   * artwork that has no name in a set, such as inline SVG.
   */
  identity?: boolean
}

/**
 * One path of an icon as a vector at its own bounds, as SVG import places it, scaling with the
 * frame. Its tinted paints take the icon's `color`, and the vector records which they are.
 */
function addPath(graph: SceneGraph, frameId: string, path: IconPath, color: Color) {
  const tinted = (kind: IconPaint) => path.tint.includes(kind)
  const vector = createPlacedVector(graph, frameId, path.vectorNetwork, {
    name: 'path',
    // Resizing the icon resizes its glyph, as the frame is the icon.
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE',
    ...vectorizedPathPaints({
      fills: tinted('fill') ? path.fills.map((fill) => tintPaint(fill, color)) : path.fills,
      strokes: tinted('stroke')
        ? path.strokes.map((stroke) => tintPaint(stroke, color))
        : path.strokes
    })
  })
  if (vector && path.tint.length > 0)
    graph.updateNode(vector.id, { pluginData: withIconTint(vector, path.tint) })
}

/**
 * An icon as a frame of vector paths that keeps the icon's name, so it can be swapped,
 * recolored, and exported as an icon rather than as anonymous paths.
 */
export function placeIcon(
  graph: SceneGraph,
  parentId: string,
  icon: IconData,
  { size, color, overrides, identity = true }: PlaceIconOptions
): SceneNode {
  const name = `${icon.prefix}:${icon.name}`
  const frame = graph.createNode('FRAME', parentId, {
    name: identity ? iconLayerName(name) : icon.name,
    width: size,
    height: size,
    fills: [],
    ...overrides
  })
  for (const path of icon.paths) addPath(graph, frame.id, path, color)
  if (identity) recordIcon(graph, frame.id, name, color.a, icon.options)
  return graph.getNode(frame.id) ?? frame
}

/** An icon's paths, scaled from the size they were built at to `size`. */
function scaledPaths(icon: IconData, size: number): IconPath[] {
  const scale = size / Math.max(icon.width, icon.height)
  if (scale === 1) return icon.paths
  return icon.paths.map((path) => ({
    ...path,
    vectorNetwork: transformVectorNetwork(Matrix.scaled(scale, scale), path.vectorNetwork),
    strokes: path.strokes.map((stroke) => ({ ...stroke, weight: stroke.weight * scale }))
  }))
}

/**
 * Draws an icon into a frame that already exists, `size` square at its origin, and records the
 * icon on it, as for one placed with {@link placeIcon}, unless `identity` is off, as for artwork
 * with no name in a set. The icon may have been built at any size.
 */
export function drawIcon(
  graph: SceneGraph,
  frameId: string,
  icon: IconData,
  size: number,
  color: Color,
  { identity = true }: { identity?: boolean } = {}
): void {
  for (const path of scaledPaths(icon, size)) addPath(graph, frameId, path, color)
  if (identity) recordIcon(graph, frameId, `${icon.prefix}:${icon.name}`, color.a, icon.options)
}

/**
 * Writes the icon `name` on its frame with a fingerprint of the paths it draws now, the alpha of
 * its color, and how a set we draw ourselves drew it.
 */
function recordIcon(
  graph: SceneGraph,
  frameId: string,
  name: string,
  alpha: number,
  options?: IconOptions
): void {
  const frame = graph.getNode(frameId)
  if (!frame) return
  const glyph = iconGlyph(graph, frame, alpha)
  const icon: Icon = { name, glyph }
  if (alpha !== 1) icon.alpha = alpha
  if (options) icon.options = options
  graph.updateNode(frameId, { pluginData: withIcon(frame, icon) })
}

/**
 * Makes an icon plain artwork: its frame forgets the icon and its paths their tint, so it is
 * no longer swapped, recolored as one, or exported as `<Icon>`. The paths stay as drawn.
 */
export function detachIcon(graph: SceneGraph, frameId: string): void {
  const frame = graph.getNode(frameId)
  if (!frame || !readIcon(frame)) return
  graph.updateNode(frameId, { pluginData: withIcon(frame, null) })
  for (const path of graph.getChildren(frameId))
    if (readIconTint(path).length > 0)
      graph.updateNode(path.id, { pluginData: withIconTint(path, []) })
}

/** The color an icon's tinted paths have, or null when none takes the icon's color. */
export function iconColor(graph: SceneGraph, frame: SceneNode): Color | null {
  for (const path of graph.getChildren(frame.id)) {
    const tint = readIconTint(path)
    const paint =
      (tint.includes('fill') && path.fills[0]) || (tint.includes('stroke') && path.strokes[0])
    if (!paint) continue
    // An icon tinted before its alpha was recorded holds it in the color.
    return { ...paint.color, a: paint.color.a * iconAlpha(frame) }
  }
  return null
}

/** Sets the color of an icon's tinted paints; paths with colors of their own keep them. */
export function recolorIcon(graph: SceneGraph, frameId: string, color: Color): void {
  const frame = graph.getNode(frameId)
  if (!frame) return
  const previous = iconAlpha(frame)
  for (const path of graph.getChildren(frameId)) {
    const tint = readIconTint(path)
    if (tint.includes('fill'))
      graph.updateNode(path.id, {
        fills: path.fills.map((fill) => tintPaint(fill, color, previous))
      })
    if (tint.includes('stroke'))
      graph.updateNode(path.id, {
        strokes: path.strokes.map((stroke) => tintPaint(stroke, color, previous))
      })
  }
  const icon = readIcon(frame)
  if (!icon || color.a === previous) return
  const rest = omit(icon, ['alpha'])
  graph.updateNode(frameId, {
    pluginData: withIcon(frame, color.a === 1 ? rest : { ...rest, alpha: color.a })
  })
}

/**
 * Draws another icon in an icon's frame, keeping its position and color, so the swap reads as
 * a change of glyph. The glyph is drawn square at the frame's shorter side, whatever size `icon`
 * was built at, and centered in the frame, as one placed in a frame of that shape is. Does
 * nothing to a frame that is not an icon.
 */
export function swapIcon(graph: SceneGraph, frameId: string, icon: IconData): void {
  const frame = graph.getNode(frameId)
  if (!frame || !readIcon(frame)) return
  const color = iconColor(graph, frame) ?? BLACK
  for (const child of graph.getChildren(frameId)) graph.deleteNode(child.id)
  const name = `${icon.prefix}:${icon.name}`
  const previous = readIcon(frame)
  graph.updateNode(frameId, {
    // A layer still named after its icon takes the new icon's name; a name someone gave stays.
    name: previous && isPlacedIconName(frame.name, previous.name) ? iconLayerName(name) : frame.name
  })
  const size = Math.min(frame.width, frame.height)
  for (const path of scaledPaths(icon, size)) addPath(graph, frameId, path, color)
  centerGlyph(graph, frameId, size)
  recordIcon(graph, frameId, name, color.a, icon.options)
}
