import { TRANSPARENT } from '../constants'
import type { SceneGraph } from '../graph'
import { hasPluginData, readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Vector } from '../primitives'
import type { Fill, SceneNode } from '../types'
import type { PixelCel, PixelLayer, SpriteData } from './model'

const { sprite: SPRITE, pixelLayer: PIXEL_LAYER } = OPEN_PENCIL_PLUGIN_DATA

type PluginDataHolder = Pick<SceneNode, 'pluginData'>

/** The sprite a frame draws, if it draws one. */
export function readSprite(node: PluginDataHolder): SpriteData | undefined {
  return readPluginData(node.pluginData, SPRITE)
}

/** The sprite layer a rectangle or group frame draws, if it draws one. */
export function readPixelLayer(node: PluginDataHolder): PixelLayer | undefined {
  return readPluginData(node.pluginData, PIXEL_LAYER)
}

export function isSprite(node: PluginDataHolder): boolean {
  return hasPluginData(node.pluginData, SPRITE)
}

/** Whether a layer is a sprite's layer, without reading its cels: a check cheap enough to draw by. */
export function isPixelLayer(node: PluginDataHolder): boolean {
  return hasPluginData(node.pluginData, PIXEL_LAYER)
}

/**
 * Whether a layer is sized by its pixels: a sprite by its canvas, a pixel layer by its cel. Neither
 * resizes or turns by its handles, which would stretch the pixels off the sprite's grid.
 */
export function sizedByPixels(node: PluginDataHolder): boolean {
  return isSprite(node) || isPixelLayer(node)
}

/** The frame that draws the sprite a layer belongs to, the layer itself for a sprite. */
export function spriteOf(graph: SceneGraph, id: string): SceneNode | undefined {
  return graph.closest(id, isSprite)
}

export interface SpriteLayerEntry {
  node: SceneNode
  layer: PixelLayer
  /** 0 for a layer directly in the sprite, one more for each group around it. */
  depth: number
}

/**
 * A sprite's layers, bottom first, each group before the layers it holds. A child that is not a
 * sprite layer, such as a shape drawn into the sprite, is not one, nor is anything inside it.
 */
export function spriteLayers(graph: SceneGraph, spriteId: string): SpriteLayerEntry[] {
  const entries: SpriteLayerEntry[] = []
  const visit = (parentId: string, depth: number) => {
    for (const node of graph.getChildren(parentId)) {
      const layer = readPixelLayer(node)
      if (!layer) continue
      entries.push({ node, layer, depth })
      if (layer.kind === 'GROUP') visit(node.id, depth + 1)
    }
  }
  visit(spriteId, 0)
  return entries
}

/** The cel a layer draws in `frame`: its own, or the one a link there shares. */
export function celAt(layer: PixelLayer, frame: number): PixelCel | undefined {
  const cel = layer.cels.find((candidate) => candidate.frame === frame)
  if (cel?.link === undefined) return cel
  const shared = layer.cels.find((candidate) => candidate.frame === cel.link)
  return shared?.image === undefined ? undefined : shared
}

/** How many of the frame's units one canvas pixel takes, across and down. */
function spriteScale(spriteNode: SceneNode, sprite: SpriteData): Vector {
  return { x: spriteNode.width / sprite.width, y: spriteNode.height / sprite.height }
}

/** The image paint that draws a cel: its PNG stretched over the rectangle the cel fills. */
export function celFill(cel: PixelCel): Fill {
  return {
    type: 'IMAGE',
    imageHash: cel.image,
    imageScaleMode: 'FILL',
    color: TRANSPARENT,
    opacity: cel.opacity,
    visible: true
  }
}

/**
 * The fields that draw a layer in `frame`: a rectangle where its cel sits on the canvas, filled
 * with the cel's image, or the whole canvas with no fill when the frame has none.
 */
export function layerFieldsAt(
  spriteNode: SceneNode,
  sprite: SpriteData,
  layer: PixelLayer,
  frame: number
): Partial<SceneNode> {
  const scale = spriteScale(spriteNode, sprite)
  const cel = celAt(layer, frame)
  if (!cel) return { x: 0, y: 0, width: spriteNode.width, height: spriteNode.height, fills: [] }
  return {
    x: cel.x * scale.x,
    y: cel.y * scale.y,
    width: cel.width * scale.x,
    height: cel.height * scale.y,
    fills: [celFill(cel)]
  }
}

function withCel(cels: readonly PixelCel[], cel: PixelCel): PixelCel[] {
  return [...cels.filter((other) => other.frame !== cel.frame), cel].sort(
    (a, b) => a.frame - b.frame
  )
}

/**
 * A layer's cels with the shown frame's taken from what the layer draws: a moved layer moves its
 * cel, a fill's opacity is the cel's, a new image replaces the cel's (and its indices, which no
 * longer match), and no fill empties the frame. A linked cel's move or new image goes to the cel
 * it shares, as linked cels share one image and place.
 */
export function shownPixelLayer(
  spriteNode: SceneNode,
  sprite: SpriteData,
  node: SceneNode,
  layer: PixelLayer
): PixelLayer {
  if (layer.kind === 'GROUP') return layer
  const frame = sprite.frame
  const shown = layer.cels.find((cel) => cel.frame === frame)
  const shared =
    shown?.link === undefined ? undefined : layer.cels.find((cel) => cel.frame === shown.link)
  const target = shared?.image === undefined ? shown : shared
  const fill = node.fills.at(0)
  if (!fill) {
    return shown ? { ...layer, cels: layer.cels.filter((cel) => cel.frame !== frame) } : layer
  }
  if (fill.type !== 'IMAGE' || fill.imageHash === undefined) return layer
  const scale = spriteScale(spriteNode, sprite)
  const placed = {
    x: Math.round(node.x / scale.x),
    y: Math.round(node.y / scale.y),
    opacity: fill.opacity
  }
  if (target?.image !== undefined && target.image === fill.imageHash) {
    return { ...layer, cels: withCel(layer.cels, { ...target, ...placed }) }
  }
  // A new image keeps only the cel's frame and order; what a format kept for the old one is stale.
  const replaced = target?.image === undefined ? undefined : target
  const drawn: PixelCel = {
    frame: replaced?.frame ?? frame,
    ...placed,
    width: Math.round(node.width / scale.x),
    height: Math.round(node.height / scale.y),
    image: fill.imageHash
  }
  if (replaced?.zIndex !== undefined) drawn.zIndex = replaced.zIndex
  return { ...layer, cels: withCel(layer.cels, drawn) }
}

export interface LayerChange {
  id: string
  changes: Partial<SceneNode>
}

/**
 * What showing `frame` changes: the shown frame's cels go back into their layers' plugin data
 * first, then each layer draws its cel of `frame` and the sprite records it as shown.
 */
export function spriteFrameChanges(
  graph: SceneGraph,
  spriteId: string,
  frame: number
): LayerChange[] {
  const spriteNode = graph.getNode(spriteId)
  const sprite = spriteNode ? readSprite(spriteNode) : undefined
  if (!spriteNode || !sprite || frame < 0 || frame >= sprite.frames.length) return []
  const changes: LayerChange[] = [
    {
      id: spriteId,
      changes: { pluginData: withPluginData(spriteNode.pluginData, SPRITE, { ...sprite, frame }) }
    }
  ]
  for (const { node, layer } of spriteLayers(graph, spriteId)) {
    if (layer.kind === 'GROUP') continue
    const stored = shownPixelLayer(spriteNode, sprite, node, layer)
    changes.push({
      id: node.id,
      changes: {
        ...layerFieldsAt(spriteNode, sprite, stored, frame),
        pluginData: withPluginData(node.pluginData, PIXEL_LAYER, stored)
      }
    })
  }
  return changes
}

/** How long a sprite's frames take to play once, in seconds. */
export function spriteDuration(sprite: Pick<SpriteData, 'frames'>): number {
  return sprite.frames.reduce((total, frame) => total + frame, 0) / 1000
}

/** The frame a sprite shows `seconds` into playing it, from its start and over again. */
export function spriteFrameAt(sprite: Pick<SpriteData, 'frames'>, seconds: number): number {
  const total = sprite.frames.reduce((sum, frame) => sum + frame, 0)
  if (total <= 0) return 0
  let at = (((seconds * 1000) % total) + total) % total
  for (const [index, duration] of sprite.frames.entries()) {
    if (at < duration) return index
    at -= duration
  }
  return sprite.frames.length - 1
}

/** The moment, in seconds, a sprite's `frame` starts. */
export function spriteFrameStart(sprite: Pick<SpriteData, 'frames'>, frame: number): number {
  return sprite.frames.slice(0, frame).reduce((total, duration) => total + duration, 0) / 1000
}

/**
 * What a sprite's layers draw `seconds` into its animation, for the layers whose frame then is
 * not the one their fields show: the fields that draw each one's cel of that frame. The frame
 * the fields show keeps its edits, so a cel linked to it draws them too.
 */
export function spriteLayersAt(
  graph: SceneGraph,
  spriteNode: SceneNode,
  seconds: number
): Map<string, Partial<SceneNode>> {
  const layers = new Map<string, Partial<SceneNode>>()
  const sprite = readSprite(spriteNode)
  if (!sprite) return layers
  const frame = spriteFrameAt(sprite, seconds)
  if (frame === sprite.frame) return layers
  for (const { node, layer } of spriteLayers(graph, spriteNode.id)) {
    if (layer.kind === 'GROUP') continue
    const shown = shownPixelLayer(spriteNode, sprite, node, layer)
    layers.set(node.id, layerFieldsAt(spriteNode, sprite, shown, frame))
  }
  return layers
}

/** The images a sprite layer's cels draw and the indices they keep, for every frame. */
export function pixelLayerImages(node: PluginDataHolder): string[] {
  const layer = readPixelLayer(node)
  if (!layer) return []
  return layer.cels.flatMap((cel) => [cel.image, cel.indices].filter((hash) => hash !== undefined))
}
