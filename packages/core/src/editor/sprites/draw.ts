import { pick } from 'es-toolkit'

import type { Fill, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'
import {
  isPixelLayer,
  isSprite,
  readSprite,
  spriteFrameAt,
  spriteLayers,
  spriteLayersAt,
  spriteOf,
  type SpriteData
} from '@open-pencil/scene-graph/sprite'

import { recordFieldEdits } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import { CLEAR, PixelCanvas, type PixelColor } from './pixels'

/** The fields that draw a layer's cel: where it sits and its image. */
const CEL_FIELDS = ['x', 'y', 'width', 'height', 'fills'] as const
type CelFields = Pick<SceneNode, (typeof CEL_FIELDS)[number]>

/** The layer a tool draws on, in the sprite that holds it. */
interface DrawTarget {
  spriteNode: SceneNode
  sprite: SpriteData
  layer: SceneNode
}

interface Stroke {
  target: DrawTarget
  canvas: PixelCanvas
  before: CelFields
  color: PixelColor
  last: Vector
  /** Images this stroke put in the document for its previews, which it takes out again. */
  added: Set<string>
  /** Whether showing the playhead's frame began the edit, which the stroke's step then joins. */
  joins: boolean
}

/** A layer's new cel, recorded as one undo step. */
interface CelEdit {
  before: CelFields
  after: CelFields
  added: Set<string>
  label: string
  joins: boolean
}

/** How the pencil draws: in the current color, or clear as the eraser does. */
export type PixelStrokeMode = 'draw' | 'erase'

function toPixelColor(color: Color): PixelColor {
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255)
  return [channel(color.r), channel(color.g), channel(color.b), channel(color.a)]
}

function fromPixelColor([r, g, b, a]: PixelColor): Color {
  return { r: r / 255, g: g / 255, b: b / 255, a: a / 255 }
}

/** Canvas pixels per unit of the frame that draws the sprite, across and down. */
function pixelScale({ spriteNode, sprite }: Pick<DrawTarget, 'spriteNode' | 'sprite'>): Vector {
  return { x: sprite.width / spriteNode.width, y: sprite.height / spriteNode.height }
}

/**
 * Drawing pixels into a sprite's layers, as a pixel-art editor does: the pencil sets pixels along
 * the pointer's path, the eraser clears them, the fill fills an area of one color, and Alt picks
 * the color under the pointer. Each stroke or fill is one undo step, and a layer keeps only the
 * pixels that are not clear, as its cel.
 */
export function createPixelDrawActions(
  ctx: EditorContext,
  showSpriteFrame: (spriteId: string, frame: number) => boolean
) {
  let stroke: Stroke | null = null
  /** Where the last stroke ended, for Shift to draw a line on from it. */
  let lastEnd: { layerId: string; point: Vector } | null = null

  function spritesOnPage(): SceneNode[] {
    const sprites: SceneNode[] = []
    const visit = (id: string) => {
      for (const node of ctx.graph.getChildren(id)) {
        if (isSprite(node)) sprites.push(node)
        else visit(node.id)
      }
    }
    visit(ctx.state.currentPageId)
    return sprites
  }

  /** The sprite pixel a canvas point falls in, which may lie past the sprite's edge. */
  function pixelAt(target: Pick<DrawTarget, 'spriteNode' | 'sprite'>, x: number, y: number) {
    const inverse = Matrix.invert(getWorldMatrix(target.spriteNode, ctx.graph))
    if (!inverse) return null
    const local = Matrix.mapPoint(inverse, { x, y })
    const scale = pixelScale(target)
    return { x: Math.floor(local.x * scale.x), y: Math.floor(local.y * scale.y) }
  }

  function drawable(layer: SceneNode): boolean {
    return layer.type === 'RECTANGLE' && isPixelLayer(layer) && layer.visible && !layer.locked
  }

  /**
   * The layer a tool draws on: the selected sprite layer, or else the topmost one that can be drawn
   * on in the sprite under the point, which becomes the selected one unless `select` is false.
   */
  function targetAt(x: number, y: number, select = true): DrawTarget | null {
    const [selectedId, ...others] = ctx.state.selectedIds
    const selected = selectedId && others.length === 0 ? ctx.graph.getNode(selectedId) : undefined
    if (selected && drawable(selected)) {
      const spriteNode = spriteOf(ctx.graph, selected.id)
      const sprite = spriteNode ? readSprite(spriteNode) : undefined
      if (spriteNode && sprite) return { spriteNode, sprite, layer: selected }
    }
    for (const spriteNode of spritesOnPage().reverse()) {
      const sprite = readSprite(spriteNode)
      const pixel = sprite ? pixelAt({ spriteNode, sprite }, x, y) : null
      if (!sprite || !pixel) continue
      if (pixel.x < 0 || pixel.y < 0 || pixel.x >= sprite.width || pixel.y >= sprite.height)
        continue
      const layer = spriteLayers(ctx.graph, spriteNode.id)
        .map((entry) => entry.node)
        .findLast(drawable)
      if (!layer) return null
      if (select) ctx.setSelectedIds(new Set([layer.id]))
      return { spriteNode, sprite, layer }
    }
    return null
  }

  /** The layer a tool draws on at a point, after showing the frame the playhead stands on. */
  function drawTargetAt(x: number, y: number): { target: DrawTarget; joins: boolean } | null {
    const found = targetAt(x, y)
    if (!found) return null
    const joins = showPlayheadFrame(found)
    const target = refreshed(found)
    return target ? { target, joins } : null
  }

  /**
   * The moment the Motion playhead shows a sprite at, while it stands on the sprite's timeline or
   * one holding it; null while there is none.
   */
  function playheadTime(spriteNode: SceneNode): number | null {
    const playhead = ctx.state.motionPlayhead
    if (!playhead) return null
    return ctx.graph.closest(spriteNode.id, (node) => node.id === playhead.frameId)
      ? playhead.time
      : null
  }

  /**
   * Makes the frame the playhead shows the one the sprite's layers show, so a tool draws on what
   * the canvas shows. Returns whether that changed the document, as an undo step to join.
   */
  function showPlayheadFrame({ spriteNode, sprite }: DrawTarget): boolean {
    const time = playheadTime(spriteNode)
    const frame = time === null ? sprite.frame : spriteFrameAt(sprite, time)
    return frame !== sprite.frame && showSpriteFrame(spriteNode.id, frame)
  }

  /** `target` as it stands now, after showing a frame may have changed its layer. */
  function refreshed(target: DrawTarget): DrawTarget | null {
    const spriteNode = ctx.graph.getNode(target.spriteNode.id)
    const sprite = spriteNode ? readSprite(spriteNode) : undefined
    const layer = ctx.graph.getNode(target.layer.id)
    return spriteNode && sprite && layer ? { spriteNode, sprite, layer } : null
  }

  /**
   * The layer's cel as the canvas a tool draws into, placed by `fields` where the canvas draws the
   * layer with others than its own.
   */
  function canvasOf(target: DrawTarget, fields: Partial<SceneNode> = {}): PixelCanvas {
    const { sprite } = target
    const layer = { ...target.layer, ...fields }
    const scale = pixelScale(target)
    const fill = layer.fills.at(0)
    const png =
      fill?.type === 'IMAGE' && fill.imageHash ? ctx.graph.images.get(fill.imageHash) : null
    const at = { x: Math.round(layer.x * scale.x), y: Math.round(layer.y * scale.y) }
    return PixelCanvas.fromCel(sprite.width, sprite.height, png ?? null, at)
  }

  /**
   * The fields that draw what `canvas` holds: a rectangle over its pixels that are not clear,
   * filled with them, or the whole sprite with no fill when every pixel is clear.
   */
  function drawnFields(target: DrawTarget, canvas: PixelCanvas, added: Set<string>): CelFields {
    const { layer, spriteNode } = target
    const scale = pixelScale(target)
    const bounds = canvas.bounds()
    if (!bounds)
      return { x: 0, y: 0, width: spriteNode.width, height: spriteNode.height, fills: [] }
    const png = canvas.crop(bounds)
    const hash = computeImageHash(png)
    if (!ctx.graph.images.has(hash)) {
      ctx.graph.images.set(hash, png)
      added.add(hash)
    }
    const opacity = layer.fills.at(0)?.opacity ?? 1
    const fill: Fill = {
      type: 'IMAGE',
      imageHash: hash,
      imageScaleMode: 'FILL',
      color: TRANSPARENT,
      opacity,
      visible: true
    }
    return {
      x: bounds.x / scale.x,
      y: bounds.y / scale.y,
      width: bounds.width / scale.x,
      height: bounds.height / scale.y,
      fills: [fill]
    }
  }

  /** Records a layer's new cel as one undo step and drops the preview images it no longer needs. */
  function commit(target: DrawTarget, { before, after, added, label, joins }: CelEdit) {
    const { layer } = target
    // Back to where the edit began, so the layer's change is an edit and not a preview.
    ctx.graph.updateNodePreview(layer.id, before)
    ctx.graph.updateNode(layer.id, after)
    recordFieldEdits(ctx, { label, joinLastStep: joins }, [{ id: layer.id, before }])
    const kept = after.fills.at(0)?.imageHash
    for (const hash of added) if (hash !== kept) ctx.graph.images.delete(hash)
    ctx.requestRender()
  }

  function preview() {
    if (!stroke) return
    const fields = drawnFields(stroke.target, stroke.canvas, stroke.added)
    ctx.graph.updateNodePreview(stroke.target.layer.id, fields)
    ctx.requestRender()
  }

  /**
   * Starts a stroke at a canvas point: the pencil in the current color, or the eraser. With
   * `fromLast`, as Shift-clicking gives, it draws a line on from where the last stroke on the
   * same layer ended. Returns whether there is a layer to draw on.
   */
  function pixelStrokeBegin(
    x: number,
    y: number,
    mode: PixelStrokeMode,
    fromLast = false
  ): boolean {
    pixelStrokeCancel()
    const target = drawTargetAt(x, y)
    const point = target ? pixelAt(target.target, x, y) : null
    if (!target || !point) return false
    const color = mode === 'erase' ? CLEAR : toPixelColor(ctx.state.pixelColor)
    const canvas = canvasOf(target.target)
    const start = fromLast && lastEnd?.layerId === target.target.layer.id ? lastEnd.point : point
    canvas.line(start, point, color)
    stroke = {
      target: target.target,
      canvas,
      before: structuredClone(pick(target.target.layer, CEL_FIELDS)),
      color,
      last: point,
      added: new Set(),
      joins: target.joins
    }
    preview()
    return true
  }

  function pixelStrokeTo(x: number, y: number) {
    if (!stroke) return
    const point = pixelAt(stroke.target, x, y)
    if (!point || (point.x === stroke.last.x && point.y === stroke.last.y)) return
    stroke.canvas.line(stroke.last, point, stroke.color)
    stroke.last = point
    preview()
  }

  function pixelStrokeEnd() {
    if (!stroke) return
    const { target, canvas, before, added, last, color, joins } = stroke
    stroke = null
    lastEnd = { layerId: target.layer.id, point: last }
    const after = drawnFields(target, canvas, added)
    commit(target, { before, after, added, label: color === CLEAR ? 'Erase' : 'Draw', joins })
  }

  function pixelStrokeCancel() {
    if (!stroke) return
    const { target, before, added } = stroke
    stroke = null
    ctx.graph.updateNodePreview(target.layer.id, before)
    for (const hash of added) ctx.graph.images.delete(hash)
    ctx.requestRender()
  }

  /** Fills the area of one color under a canvas point with the current color. */
  function pixelFill(x: number, y: number): boolean {
    pixelStrokeCancel()
    clearPixelFillPreview()
    const found = drawTargetAt(x, y)
    const point = found ? pixelAt(found.target, x, y) : null
    if (!found || !point) return false
    const { target, joins } = found
    const canvas = canvasOf(target)
    if (!canvas.fill(point, toPixelColor(ctx.state.pixelColor))) return joins
    const added = new Set<string>()
    const before = structuredClone(pick(target.layer, CEL_FIELDS))
    commit(target, {
      before,
      after: drawnFields(target, canvas, added),
      added,
      label: 'Fill',
      joins
    })
    return true
  }

  /**
   * Takes the current color from the topmost visible layer that has a pixel under a canvas point.
   * Returns whether one did.
   */
  function pixelPickColor(x: number, y: number): boolean {
    for (const spriteNode of spritesOnPage().reverse()) {
      const sprite = readSprite(spriteNode)
      const point = sprite ? pixelAt({ spriteNode, sprite }, x, y) : null
      if (!sprite || !point) continue
      const layers = spriteLayers(ctx.graph, spriteNode.id)
        .map((entry) => entry.node)
        .filter((layer) => layer.type === 'RECTANGLE' && layer.visible)
      // The layers as the canvas draws them, at the frame the playhead shows.
      const time = playheadTime(spriteNode)
      const drawn = time === null ? new Map() : spriteLayersAt(ctx.graph, spriteNode, time)
      for (const layer of layers.reverse()) {
        const fields = drawn.get(layer.id)
        const color = canvasOf({ spriteNode, sprite, layer }, fields).get(point.x, point.y)
        if (color[3] === 0) continue
        ctx.state.pixelColor = fromPixelColor(color)
        return true
      }
    }
    return false
  }

  /** What the last preview was of, so a pointer moving within one pixel builds it once. */
  let previewKey: string | null = null

  /**
   * Shows the area the paint bucket would fill under a canvas point, without changing the
   * document or the selection: the layer's pixels as the canvas draws them, at the playhead's
   * frame. Shows none outside a sprite, or where the fill would change nothing.
   */
  function pixelFillHover(x: number, y: number) {
    const target = stroke ? null : targetAt(x, y, false)
    const point = target ? pixelAt(target, x, y) : null
    if (!target || !point) return clearPixelFillPreview()
    const { spriteNode, sprite, layer } = target
    const color = toPixelColor(ctx.state.pixelColor)
    const fill = layer.fills.at(0)
    const key = [layer.id, point.x, point.y, fill?.imageHash, layer.x, layer.y, color].join(',')
    if (key === previewKey) return
    previewKey = key
    const time = playheadTime(spriteNode)
    const fields =
      time === null ? undefined : spriteLayersAt(ctx.graph, spriteNode, time).get(layer.id)
    const area = canvasOf(target, fields).fillArea(point, color)
    if (!area) {
      ctx.state.pixelFillPreview = null
      ctx.requestRender()
      return
    }
    const pixels = new Uint8Array(area.length * 4)
    const shown: PixelColor = [color[0], color[1], color[2], Math.round(color[3] / 2)]
    for (let index = 0; index < area.length; index++) {
      if (area[index]) pixels.set(shown, index * 4)
    }
    ctx.state.pixelFillPreview = {
      spriteId: spriteNode.id,
      width: sprite.width,
      height: sprite.height,
      pixels
    }
    ctx.requestRender()
  }

  function clearPixelFillPreview() {
    previewKey = null
    if (ctx.state.pixelFillPreview === null) return
    ctx.state.pixelFillPreview = null
    ctx.requestRender()
  }

  function setPixelColor(color: Color) {
    ctx.state.pixelColor = { ...color }
  }

  return {
    pixelStrokeBegin,
    pixelStrokeTo,
    pixelStrokeEnd,
    pixelStrokeCancel,
    pixelFill,
    pixelPickColor,
    pixelFillHover,
    clearPixelFillPreview,
    setPixelColor
  }
}
