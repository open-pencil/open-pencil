import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { stillContentKey, stillFramePixels } from '@open-pencil/scene-graph/paints'
import type { Size } from '@open-pencil/scene-graph/primitives'
import {
  hasShaderEffect,
  isShaderFrameCurrent,
  readShaderPaints,
  shaderEffectChain,
  shaderOfPaint,
  withShaderPaints,
  type ShaderPaint,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { randomHex } from '@open-pencil/std/random'

import type { EditorContext, EditorOptions } from '#core/editor/types'

import { clipShaderEffectFrame, renderShaderEffectInput } from './input'
import type { ShaderRasterizer } from './types'

/** How long a layer must keep its size before its frames are drawn again. */
const SETTLE_MS = 150

/** How far drawing a page's shader frames has got. */
export interface ShaderFramesProgress {
  phase: 'drawing-shaders'
  completed: number
  total: number
}

/** Fields whose change can leave a shader's frame out of date. */
const FRAME_FIELDS = ['fills', 'strokes', 'effects', 'pluginData', 'width', 'height'] as const

/**
 * Fields that move a layer or change how the canvas composites it without changing what it draws,
 * which a Shader effect takes in: its place, turn, name, opacity, and blending.
 */
const PLACEMENT_FIELDS = new Set<string>([
  'x',
  'y',
  'rotation',
  'skew',
  'flipX',
  'flipY',
  'name',
  'opacity',
  'blendMode',
  'locked',
  'expanded'
])

/**
 * A frame a layer shows: a paint's shader, or its Shader effects', which take in the layer itself.
 * `shader` is the entry whose image holds the frame, and `preset` what the frame draws: a paint's
 * own, or every visible Shader effect's in turn (`shaderEffectChain`).
 */
interface ShownShader {
  shader: ShaderPaint
  preset: ShaderPreset
  input: boolean
}

/** The frames `node`'s paints and Shader effects show. */
function shownShaders(node: SceneNode): ShownShader[] {
  const paints = [...node.fills, ...node.strokes].flatMap((paint) => {
    const shader = shaderOfPaint(node, paint)
    return shader ? [{ shader, preset: shader.preset, input: false }] : []
  })
  const chain = shaderEffectChain(node)
  return chain ? [...paints, { ...chain, input: true }] : paints
}

/** The shaders of `image` that layers other than `id` show, as a copy of a layer shows its original's. */
function shownElsewhere(
  graph: SceneGraph,
  id: string,
  image: string
): { node: SceneNode; shown: ShownShader }[] {
  return [...graph.getAllNodes()].flatMap((node) =>
    node.id === id
      ? []
      : shownShaders(node)
          .filter((shown) => shown.shader.image === image)
          .map((shown) => ({ node, shown }))
  )
}

/** `node`'s paints and Shader effects, those showing the shader of `image` showing `next`. */
function withShaderImage(
  node: SceneNode,
  image: string,
  next: string
): Pick<SceneNode, 'fills' | 'strokes' | 'effects'> {
  const paint = <T extends Fill>(item: T): T =>
    item.type === 'IMAGE' && item.imageHash === image ? { ...item, imageHash: next } : item
  return {
    fills: node.fills.map(paint),
    strokes: node.strokes.map(paint),
    effects: node.effects.map((effect) =>
      effect.shader?.image === image
        ? { ...effect, shader: { ...effect.shader, image: next } }
        : effect
    )
  }
}

/**
 * Keeps every shader paint's still frame drawn for its preset and its layer's size. A frame is
 * redrawn when its preset changes or its layer settles at a new size, and stored under the
 * image the paint already shows, so undoing any edit keeps paint and shader together; a copy of
 * the layer showing that image too takes an image of its own when it draws. Frames
 * are drawn one at a time, since each one takes the GPU.
 */
export function createShaderFrames(
  ctx: EditorContext,
  options?: Pick<EditorOptions, 'shaderRasterizer'>
) {
  let rasterizer: ShaderRasterizer | null = options?.shaderRasterizer ?? null
  /**
   * What this session drew under each image and for which layer, which outranks a saved frame's
   * size. A Shader effect's frame drawn for another layer, as a copy's original, is the copy's too
   * only until the copy changes.
   */
  const drawn = new Map<string, { key: string; id: string }>()
  /**
   * How many times each layer with a Shader effect has drawn differently this session, which its
   * effect's frame follows. A saved frame is current until the layer first changes.
   */
  const versions = new Map<string, number>()
  /** The layer whose frame is being stored, whose own write is not an edit of what it draws. */
  let storing: string | null = null

  const frameKey = ({ preset, input }: ShownShader, node: SceneNode) =>
    JSON.stringify([
      preset,
      Math.round(node.width),
      Math.round(node.height),
      input ? (versions.get(node.id) ?? 0) : 0
    ])
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let drawing: Promise<void> | null = null

  function isCurrent(shown: ShownShader, node: SceneNode): boolean {
    const { shader, input } = shown
    const entry = drawn.get(shader.image)
    if (entry && (entry.id === node.id || !input)) return entry.key === frameKey(shown, node)
    if (input && versions.has(node.id)) return false
    return (
      isShaderFrameCurrent({ ...shader, preset: shown.preset }, node) &&
      ctx.graph.images.has(shader.image)
    )
  }

  /**
   * Whether `node`, a new layer, shows a Shader effect frame it shares with a layer whose content
   * changed since drawing it, as a copy made before its original redrew does; that frame shows the
   * original's old content.
   */
  function copiesStaleFrame(node: SceneNode): boolean {
    return shownShaders(node).some(
      ({ shader, input }) =>
        input &&
        shownElsewhere(ctx.graph, node.id, shader.image).some(
          (other) => other.shown.input && !isCurrent(other.shown, other.node)
        )
    )
  }

  /**
   * Marks what `id` and every layer around it with a Shader effect draw as changed. The walk visits
   * at most as many layers as the graph holds, as `closest` does, so a parent cycle cannot hang it.
   */
  function changedWithin(id: string | null, self = true) {
    const graph = ctx.graph
    let node = id ? graph.getNode(id) : undefined
    for (let steps = 0; node && steps < graph.nodes.size; steps++) {
      if ((self || node.id !== id) && hasShaderEffect(node)) {
        versions.set(node.id, (versions.get(node.id) ?? 0) + 1)
        schedule(node.id)
      }
      node = node.parentId ? graph.getNode(node.parentId) : undefined
    }
  }

  function schedule(id: string) {
    if (!rasterizer) return
    pending.add(id)
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void drain()
    }, SETTLE_MS)
  }

  /** The shaders on `pageId` whose frames are missing or out of date. */
  function staleOnPage(pageId: string): { id: string; shown: ShownShader }[] {
    const graph = ctx.graph
    return [...graph.getAllNodes()].flatMap((node) => {
      if (readShaderPaints(node).length === 0 || !graph.isDescendant(node.id, pageId)) return []
      return shownShaders(node)
        .filter((shown) => !isCurrent(shown, node))
        .map((shown) => ({ id: node.id, shown }))
    })
  }

  /**
   * What a Shader effect takes in, drawn by one of the editor's renderers; null without one, and
   * the effect keeps the frame it has.
   */
  function effectInput(id: string, pixels: Size): Uint8Array | null {
    for (const renderer of ctx.getRenderers())
      return renderShaderEffectInput(renderer, ctx.graph, id, pixels)
    return null
  }

  /** A Shader effect's `frame` kept within its layer's shape, by one of the editor's renderers. */
  function effectFrameInShape(id: string, frame: Uint8Array): Uint8Array {
    for (const renderer of ctx.getRenderers())
      return clipShaderEffectFrame(renderer, ctx.graph, id, frame)
    return frame
  }

  async function drawFrame(id: string, shown: ShownShader, active: ShaderRasterizer) {
    const graph = ctx.graph
    const node = graph.getNode(id)
    if (!node) return
    const { shader } = shown
    const key = frameKey(shown, node)
    const size = { width: node.width, height: node.height }
    const pixels = stillFramePixels(size)
    const input = shown.input ? effectInput(id, pixels) : undefined
    if (input === null) return
    const bytes = await active.render(shown.preset, pixels, input)
    // The preset, the layer, or the document may have changed while the frame was drawn.
    const now = graph === ctx.graph ? graph.getNode(id) : undefined
    const current = now && shownShaders(now).find((item) => item.shader.image === shader.image)
    if (!bytes || !now || !current || frameKey(current, now) !== key) return
    const frame = shown.input ? effectFrameInShape(id, bytes) : bytes
    // A copy of a layer shows its shaders' images until one of them draws a frame of its own.
    const image = shownElsewhere(graph, id, shader.image).length > 0 ? randomHex(20) : shader.image
    const renamed = image === shader.image ? null : withShaderImage(now, shader.image, image)
    const shows = renamed ?? now
    graph.images.set(image, frame)
    drawn.set(image, { key, id })
    for (const renderer of ctx.getRenderers()) renderer.forgetImage(image)
    const pluginData = withShaderPaints(
      now,
      [...shows.fills, ...shows.strokes],
      [
        {
          ...current.shader,
          image,
          frame: { ...size, preset: stillContentKey(current.preset) }
        }
      ],
      shows.effects
    )
    // Not an edit of its own: the frame follows the preset and size an edit set.
    storing = id
    try {
      graph.updateNode(id, renamed ? { ...renamed, pluginData } : { pluginData })
    } finally {
      storing = null
    }
    ctx.requestRender()
  }

  async function drawPending() {
    while (pending.size > 0) {
      const active = rasterizer
      if (!active) return
      const [id] = pending
      pending.delete(id)
      const node = ctx.graph.getNode(id)
      if (!node) continue
      for (const shown of shownShaders(node)) {
        if (isCurrent(shown, node)) continue
        // A frame that fails to draw keeps the one it has, and the next edit tries again.
        await drawFrame(id, shown, active).catch((error: unknown) => {
          console.warn('Could not draw a shader frame', error)
        })
      }
    }
  }

  /**
   * Runs `work` once no other drawing is under way, so frames draw one at a time. A drawing that
   * fails or is cancelled fails only for its own caller, not for the one waiting after it.
   */
  async function exclusive(work: () => Promise<void>): Promise<void> {
    if (drawing) {
      await drawing.catch(() => undefined)
      return exclusive(work)
    }
    drawing = work().finally(() => {
      drawing = null
    })
    await drawing
  }

  /** Draws what is pending, after any drawing already under way. */
  async function drain(): Promise<void> {
    if (pending.size > 0) await exclusive(drawPending)
  }

  /**
   * Draws the frames `pageId` needs before it is shown, as its fonts are loaded first, so the
   * page never appears with a shader missing. Without a rasterizer the saved frames stay.
   */
  async function drawPageShaderFrames(
    pageId: string,
    options: { signal?: AbortSignal; onProgress?: (progress: ShaderFramesProgress) => void } = {}
  ): Promise<void> {
    const active = rasterizer
    const stale = active ? staleOnPage(pageId) : []
    if (!active || stale.length === 0) return
    const progress = (completed: number) =>
      options.onProgress?.({ phase: 'drawing-shaders', completed, total: stale.length })
    progress(0)
    await exclusive(async () => {
      // A switch cancelled while other frames were drawing stops before drawing its own.
      for (const [index, { id, shown }] of stale.entries()) {
        options.signal?.throwIfAborted()
        await drawFrame(id, shown, active).catch((error: unknown) => {
          console.warn('Could not draw a shader frame', error)
        })
        options.signal?.throwIfAborted()
        progress(index + 1)
      }
    })
  }

  ctx.onEditorEvent('node:created', (node) => {
    if (readShaderPaints(node).length > 0) schedule(node.id)
    if (copiesStaleFrame(node)) versions.set(node.id, (versions.get(node.id) ?? 0) + 1)
    changedWithin(node.parentId)
  })
  ctx.onEditorEvent('node:updated', (id, changes) => {
    const node = ctx.graph.getNode(id)
    if (!node) return
    if (FRAME_FIELDS.some((field) => field in changes) && readShaderPaints(node).length > 0)
      schedule(id)
    // A layer's frame storing itself changes nothing it draws; the layers around it take the
    // frame in, as they take in any change of what it draws.
    const drawsDifferently = Object.keys(changes).some((field) => !PLACEMENT_FIELDS.has(field))
    if (storing === id) changedWithin(id, false)
    else if (drawsDifferently) changedWithin(id)
    else changedWithin(node.parentId)
  })
  ctx.onEditorEvent('node:deleted', (_id, parentId) => changedWithin(parentId))
  ctx.onEditorEvent('node:reparented', (_id, oldParentId, newParentId) => {
    changedWithin(oldParentId)
    changedWithin(newParentId)
  })
  ctx.onEditorEvent('node:reordered', (_id, parentId) => changedWithin(parentId))
  // A new document's frames are drawn page by page as each is prepared.
  ctx.onEditorEvent('graph:replaced', () => {
    drawn.clear()
    pending.clear()
    versions.clear()
  })

  /** Draws shader frames with `next`, or stops drawing them when null. */
  function setShaderRasterizer(next: ShaderRasterizer | null) {
    if (rasterizer === next) return
    rasterizer?.destroy?.()
    rasterizer = next
  }

  const hasShaderRasterizer = () => rasterizer !== null

  /** Resolves once every frame waiting to be drawn has been drawn. */
  async function settleShaderFrames(): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    // A frame already being drawn has left the queue, and is stored only once its render is done.
    await drawing?.catch(() => undefined)
    await drain()
  }

  /**
   * Whether a frame is being stored, which follows the preset and size an edit set, as layout
   * follows the layers: no edit of its own, though a save or recovery copy keeps it.
   */
  const isStoringShaderFrame = () => storing !== null

  return {
    setShaderRasterizer,
    hasShaderRasterizer,
    settleShaderFrames,
    drawPageShaderFrames,
    isStoringShaderFrame
  }
}
