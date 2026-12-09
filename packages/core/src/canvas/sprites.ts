import type { Canvas, Image, Paint } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isPixelLayer, readSprite, type SpriteData } from '@open-pencil/scene-graph/sprite'

import { setPaintBlendMode } from '#core/canvas/blend/modes'
import { placedImageShader } from '#core/canvas/fills/paint'
import { animatedNode } from '#core/canvas/layer-motion'
import { fillWithShader, keptShader } from '#core/canvas/renderer/shaders'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { defineShader } from '#core/canvas/sksl'

import transparencySource from './transparency.sksl?raw'

/**
 * The largest canvas a sprite is composited at, in pixels; a larger sprite draws its layers one
 * by one, each without antialiased edges.
 */
const MAX_COMPOSITE_PIXELS = 4096 * 4096

const encoder = new TextEncoder()

/** Checks of white and #CCCCCC, as image editors draw transparency. */
const CHECK_LIGHT = 1
const CHECK_DARK = 204 / 255
const TRANSPARENCY_CHECKS = defineShader<{ cell: number; light: number; dark: number }>(
  'transparency checks',
  transparencySource
)

/** A pixel layer's image paint: its cel, when it draws one. */
function celFill(node: SceneNode): (Fill & { imageHash: string }) | null {
  const fill = node.fills.at(0)
  if (fill?.type !== 'IMAGE' || fill.imageHash === undefined || !fill.visible) return null
  return { ...fill, imageHash: fill.imageHash }
}

/**
 * What a sprite's composite shows, as a key: every layer it draws, with its image, place,
 * visibility, opacity, and blending. A layer that changes gives the sprite a new composite.
 */
function compositeKey(
  graph: SceneGraph,
  spriteNode: SceneNode,
  sprite: SpriteData,
  overlays: RenderOverlays
): string {
  const parts: (string | number | boolean)[] = [sprite.width, sprite.height]
  const visit = (parentId: string) => {
    for (const child of graph.getChildren(parentId)) {
      const node = animatedNode(child, overlays)
      if (!isPixelLayer(node)) continue
      parts.push(node.id, node.visible, node.opacity, node.blendMode, node.x, node.y)
      const fill = celFill(node)
      if (fill) parts.push(fill.imageHash, fill.opacity)
      if (node.type === 'FRAME') visit(node.id)
    }
  }
  visit(spriteNode.id)
  return `sprite:${computeImageHash(encoder.encode(parts.join('|')))}`
}

/** A cel's image decoded, from the renderer's cache where it already is; `owned` when not cached. */
function celImage(
  r: SkiaRenderer,
  graph: SceneGraph,
  hash: string
): { image: Image; owned: boolean } | null {
  const cached = r.images.cache.get(hash)
  if (cached) return { image: cached, owned: false }
  const bytes = graph.images.get(hash)
  const decoded = bytes ? r.ck.MakeImageFromEncoded(bytes) : null
  if (!decoded) return null
  const image = decoded.makeCopyWithDefaultMipmaps()
  decoded.delete()
  return { image, owned: !r.images.cache.set(hash, image) }
}

/**
 * Draws the layers in `parentId` onto a canvas one pixel per sprite pixel, as Aseprite composites
 * a frame: each cel at its whole-pixel place, under its layer's and its own opacity and its
 * layer's blend mode, and a group that does not pass through as one layer.
 */
function drawLayers(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  parentId: string,
  scale: Vector,
  overlays: RenderOverlays
): void {
  for (const child of graph.getChildren(parentId)) {
    const node = animatedNode(child, overlays)
    if (!isPixelLayer(node) || !node.visible) continue
    canvas.save()
    canvas.translate(Math.round(node.x * scale.x), Math.round(node.y * scale.y))
    const paint = new r.ck.Paint()
    try {
      if (node.type === 'FRAME') {
        if (node.opacity < 1 || node.blendMode !== 'PASS_THROUGH') {
          paint.setAlphaf(node.opacity)
          setPaintBlendMode(r, paint, node.blendMode === 'PASS_THROUGH' ? 'NORMAL' : node.blendMode)
          canvas.saveLayer(paint)
        }
        drawLayers(r, canvas, graph, node.id, scale, overlays)
      } else {
        drawCel(r, canvas, graph, node, paint)
      }
    } finally {
      paint.delete()
      canvas.restore()
    }
  }
}

function drawCel(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  paint: Paint
): void {
  const fill = celFill(node)
  const cel = fill ? celImage(r, graph, fill.imageHash) : null
  if (!fill || !cel) return
  try {
    paint.setAlphaf(node.opacity * fill.opacity)
    setPaintBlendMode(r, paint, node.blendMode)
    const { image } = cel
    canvas.drawImageRectOptions(
      image,
      r.ck.XYWHRect(0, 0, image.width(), image.height()),
      r.ck.XYWHRect(0, 0, image.width(), image.height()),
      r.ck.FilterMode.Nearest,
      r.ck.MipmapMode.None,
      paint
    )
  } finally {
    if (cel.owned) cel.image.delete()
  }
}

/** The sprite's frame shown as one image, composited on first use and kept with decoded images. */
function spriteComposite(
  r: SkiaRenderer,
  graph: SceneGraph,
  spriteNode: SceneNode,
  sprite: SpriteData,
  overlays: RenderOverlays
): { image: Image; owned: boolean } | null {
  const key = compositeKey(graph, spriteNode, sprite, overlays)
  const cached = r.images.cache.get(key)
  if (cached) return { image: cached, owned: false }
  const surface = r.ck.MakeSurface(sprite.width, sprite.height)
  if (!surface) return null
  try {
    const canvas = surface.getCanvas()
    canvas.clear(r.ck.TRANSPARENT)
    const scale = { x: sprite.width / spriteNode.width, y: sprite.height / spriteNode.height }
    drawLayers(r, canvas, graph, spriteNode.id, scale, overlays)
    const image = surface.makeImageSnapshot()
    return { image, owned: !r.images.cache.set(key, image) }
  } finally {
    surface.dispose()
  }
}

/**
 * Draws a sprite's layers as one image, as a pixel-art editor shows a frame, each layer as a
 * playing timeline draws it, when `node` draws a sprite small enough to composite: its layers meet
 * without seams at any zoom, and the image is sampled as any image is, its pixels sharp squares
 * once each spans over a device pixel. Returns whether it drew them; the caller then draws only
 * the children that are not sprite layers.
 */
function drawSpriteComposite(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays
): boolean {
  if (node.type !== 'FRAME') return false
  const sprite = readSprite(node)
  if (!sprite || sprite.width * sprite.height > MAX_COMPOSITE_PIXELS) return false
  if (node.width <= 0 || node.height <= 0) return false
  const composite = spriteComposite(r, graph, node, sprite, overlays)
  if (!composite) return false
  const fill: Fill = {
    type: 'IMAGE',
    imageScaleMode: 'FILL',
    color: TRANSPARENT,
    opacity: 1,
    visible: true
  }
  const paint = new r.ck.Paint()
  try {
    const shader = placedImageShader(r, fill, node, graph, composite.image)
    paint.setShader(shader)
    paint.setAntiAlias(true)
    canvas.drawRect(r.ck.XYWHRect(0, 0, node.width, node.height), paint)
    shader.delete()
  } finally {
    paint.delete()
    if (composite.owned) composite.image.delete()
  }
  return true
}

/**
 * Checks under a sprite while the editor shows it, as a pixel-art editor shows its canvas, so an
 * empty sprite is a place to draw and its transparent pixels look transparent. Light and dark
 * squares of a quarter of the sprite's grid, which is 16 pixels in a new one.
 */
function drawTransparencyChecks(r: SkiaRenderer, canvas: Canvas, node: SceneNode) {
  if (!r.transparencyChecks || node.type !== 'FRAME') return
  const sprite = readSprite(node)
  if (!sprite || node.width <= 0 || node.height <= 0) return
  const cell = Math.max(1, Math.round((sprite.grid.width || 16) / 4)) * (node.width / sprite.width)
  const shader = keptShader(r.ck, r.shaders, TRANSPARENCY_CHECKS, {
    cell,
    light: CHECK_LIGHT,
    dark: CHECK_DARK
  })
  fillWithShader(canvas, r.auxFill, shader, r.ck.XYWHRect(0, 0, node.width, node.height))
}

/**
 * The children of `node` the scene draws one by one, in paint order. A sprite draws its layers
 * as one image first, leaving only what is not one of its layers, such as a shape drawn over it.
 */
export function childrenDrawnApart(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays
): readonly string[] {
  drawTransparencyChecks(r, canvas, node)
  if (!drawSpriteComposite(r, canvas, graph, node, overlays)) return paintOrder(node)
  return paintOrder(node).filter((id) => {
    const child = graph.getNode(id)
    return !child || !isPixelLayer(child)
  })
}
