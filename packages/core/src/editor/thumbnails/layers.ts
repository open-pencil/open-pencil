import type { SceneGraph } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { createPatternSourceLookup, patternSourceIds } from '@open-pencil/scene-graph/paints'
import { appendAll } from '@open-pencil/std/arrays'

import { ResourceCache } from '#core/cache/resource'
import { PatternTargets } from '#core/canvas/patterns/tiles'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { nextFrame } from '#core/editor/next-frame'
import type { EditorEventName, EditorEvents } from '#core/editor/types'
import { exportBounds, renderNodesToPixels } from '#core/io/formats/raster/render'
import type { RasterPixels } from '#core/io/formats/raster/surface'
import { findPageId } from '#core/io/subgraph'
import { fontManager } from '#core/text/font/manager'

/** What layer thumbnails read from the editor; an `Editor` is one. */
export interface LayerThumbnailHost {
  readonly graph: SceneGraph
  readonly renderer: SkiaRenderer | null
  isInteractiveEditing(): boolean
  onEditorEvent<K extends EditorEventName>(event: K, handler: EditorEvents[K]): () => void
}

/** A layer drawn whole and on its own, as its export shows it, its longest side `size` pixels. */
export interface LayerThumbnailRequest {
  nodeId: string
  size: number
}

/** A drawn thumbnail: its pixels, and the page region they cover, as the layer's export does. */
export interface LayerThumbnail {
  pixels: RasterPixels
  bounds: VisualBounds
}

/** Hears a thumbnail each time it is drawn; null when the layer draws nothing or is gone. */
export type LayerThumbnailListener = (thumbnail: LayerThumbnail | null) => void

export interface LayerThumbnailOptions {
  /** How long edits pause before thumbnails are drawn again. */
  settleMs?: number
  /** How long a frame spends drawing thumbnails; at least one is drawn in each. */
  budgetMs?: number
  /** How many bytes of pixels thumbnails no one watches keep, to show again at once. */
  maxIdleBytes?: number
  /** Runs `callback` after `delayMs`; returns what cancels it. `setTimeout` by default. */
  delay?: (callback: () => void, delayMs: number) => () => void
  /** Runs `callback` before the next frame; returns what cancels it. */
  frame?: (callback: () => void) => () => void
  /** The time in milliseconds, which `delay` keeps to. `performance.now` by default. */
  now?: () => number
}

const DEFAULT_SETTLE_MS = 150
const DEFAULT_BUDGET_MS = 4
const DEFAULT_MAX_IDLE_BYTES = 16 * 1024 * 1024

function delayWithTimeout(callback: () => void, delayMs: number): () => void {
  const id = setTimeout(callback, delayMs)
  return () => clearTimeout(id)
}

interface WatchedThumbnail {
  request: LayerThumbnailRequest
  listeners: Set<LayerThumbnailListener>
  /** Undefined until first drawn. */
  thumbnail: LayerThumbnail | null | undefined
  stale: boolean
}

function thumbnailKey({ nodeId, size }: LayerThumbnailRequest): string {
  return `${nodeId}@${size}`
}

type PatternSourceLookup = ReturnType<typeof createPatternSourceLookup>

function patternSourcesDrawnWith(
  graph: SceneGraph,
  rootId: string,
  findSource: PatternSourceLookup
): Set<string> {
  const sources = new Set<string>()
  const visited = new Set<string>()
  const pending = [rootId]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const node = visited.has(id) ? undefined : graph.getNode(id)
    visited.add(id)
    if (!node) {
      continue
    }
    for (const sourceId of patternSourceIds(node)) {
      sources.add(sourceId)
      const source = findSource(sourceId)
      if (source) {
        sources.add(source.id)
        pending.push(source.id)
      }
    }
    appendAll(pending, node.childIds)
  }
  return sources
}

/**
 * Layer thumbnails drawn with the editor's renderer and kept until what they show changes. A layer
 * is drawn again only after an edit to it or to a layer inside it, once edits pause, never during
 * an interactive edit, and a few at a time between frames. Changes that reach every layer, such
 * as another document, a color space, or a font loading, draw all of them again, and text that
 * waited for its fonts draws the layers around it again once it shows.
 */
export class LayerThumbnails {
  private readonly watched = new Map<string, WatchedThumbnail>()
  private readonly idle: ResourceCache<string, LayerThumbnail | null>
  /** Thumbnail keys by the layer they show, watched or idle. */
  private readonly keysByNode = new Map<string, Set<string>>()
  private readonly keysByPatternSource = new PatternTargets()
  /** Thumbnails that may be drawn as soon as there is time, in the order they were asked for. */
  private readonly due = new Set<string>()
  /** Edited thumbnails waiting for edits to pause, each with the earliest time it may be drawn. */
  private readonly waiting = new Map<string, number>()
  private readonly settleMs: number
  private readonly budgetMs: number
  private readonly delay: NonNullable<LayerThumbnailOptions['delay']>
  private readonly frame: NonNullable<LayerThumbnailOptions['frame']>
  private readonly now: () => number
  private readonly stops: Array<() => void>
  private cancelDelay: (() => void) | null = null
  /** When the delay set runs. */
  private delayedUntil = Infinity
  private cancelFrame: (() => void) | null = null

  constructor(
    private readonly host: LayerThumbnailHost,
    options: LayerThumbnailOptions = {}
  ) {
    this.settleMs = options.settleMs ?? DEFAULT_SETTLE_MS
    this.budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS
    this.delay = options.delay ?? delayWithTimeout
    this.frame = options.frame ?? nextFrame
    this.now = options.now ?? (() => performance.now())
    this.idle = new ResourceCache({
      maxWeight: options.maxIdleBytes ?? DEFAULT_MAX_IDLE_BYTES,
      weight: (thumbnail) => thumbnail?.pixels.data.byteLength ?? 0,
      maxEntries: 1024,
      dispose: (_thumbnail, key, reason) => {
        if (reason !== 'replace' && !this.watched.has(key)) this.unindex(key)
      }
    })
    const changed = (id: string) => this.layerChanged(id)
    const all = () => this.everythingChanged()
    this.stops = [
      host.onEditorEvent('node:created', (node) => {
        this.layerChanged(node.id)
        this.patternSourceChanged(node.source.id)
      }),
      host.onEditorEvent('node:updated', changed),
      host.onEditorEvent('node:previewUpdated', changed),
      host.onEditorEvent('node:deleted', (id, parentId) => {
        this.layerChanged(id)
        this.layerChanged(parentId)
      }),
      host.onEditorEvent('node:reparented', (id, oldParentId) => {
        this.layerChanged(id)
        this.layerChanged(oldParentId)
      }),
      host.onEditorEvent('node:reordered', (id, _parentId, _index, previousParentId) => {
        this.layerChanged(id)
        this.layerChanged(previousParentId)
      }),
      host.onEditorEvent('graph:replaced', all),
      host.onEditorEvent('document:color-space-changed', all),
      host.onEditorEvent('font:loaded', all),
      // Text kept off the canvas while its fonts load shows once they have, which can come after
      // the font that loaded drew every layer again without it.
      fontManager.onNodesUnblocked((graph, nodeIds) => {
        if (graph === host.graph) for (const id of nodeIds) this.layerChanged(id)
      })
    ]
  }

  /**
   * Hears the thumbnail `request` asks for: at once when one is kept and still current, and
   * after each time it is drawn. The returned function stops listening.
   */
  watch(request: LayerThumbnailRequest, listener: LayerThumbnailListener): () => void {
    const key = thumbnailKey(request)
    let entry = this.watched.get(key)
    if (!entry) {
      const kept = this.idle.peek(key)
      const hasKept = kept !== undefined
      entry = { request, listeners: new Set(), thumbnail: kept, stale: !hasKept }
      this.watched.set(key, entry)
      if (hasKept) {
        this.idle.delete(key)
      }
      this.index(key, request.nodeId)
      if (entry.stale) this.queue(key, 0)
    }
    entry.listeners.add(listener)
    if (entry.thumbnail !== undefined) listener(entry.thumbnail)

    return () => this.unwatch(key, listener)
  }

  /**
   * Draws every thumbnail waiting to be drawn now, without waiting for edits to pause; with no
   * renderer yet they keep waiting for one.
   */
  flush(): void {
    this.cancelScheduled()
    if (!this.host.renderer) {
      if (this.due.size + this.waiting.size > 0) this.drawAfter(this.settleMs)
      return
    }
    for (const key of this.waiting.keys()) this.due.add(key)
    this.waiting.clear()
    const findSource = createPatternSourceLookup(this.host.graph)
    for (const key of this.due) this.drawKey(key, findSource)
  }

  /** Lets go of thumbnails drawn for layers nothing shows now; they are drawn again when asked. */
  releaseIdle(): void {
    this.idle.clear()
  }

  dispose(): void {
    this.cancelScheduled()
    for (const stop of this.stops) stop()
    this.watched.clear()
    this.idle.clear()
    this.keysByNode.clear()
    this.keysByPatternSource.clear()
    this.due.clear()
    this.waiting.clear()
  }

  private unwatch(key: string, listener: LayerThumbnailListener): void {
    const entry = this.watched.get(key)
    if (!entry?.listeners.delete(listener) || entry.listeners.size > 0) return
    this.watched.delete(key)
    this.due.delete(key)
    this.waiting.delete(key)
    // A current thumbnail is kept to show again; a stale one would be drawn again anyway.
    if (entry.thumbnail === undefined || entry.stale || !this.idle.set(key, entry.thumbnail)) {
      this.unindex(key)
    }
  }

  private index(key: string, nodeId: string): void {
    const keys = this.keysByNode.get(nodeId) ?? new Set<string>()
    keys.add(key)
    this.keysByNode.set(nodeId, keys)
  }

  private unindex(key: string): void {
    this.keysByPatternSource.forgetTarget(key)
    const nodeId = key.slice(0, key.lastIndexOf('@'))
    const keys = this.keysByNode.get(nodeId)
    keys?.delete(key)
    if (keys?.size === 0) this.keysByNode.delete(nodeId)
  }

  private layerChanged(id: string | null | undefined): void {
    if (!id || this.keysByNode.size === 0) return
    const graph = this.host.graph
    const seen = new Set<string>()
    for (let nodeId: string | null = id; nodeId && !seen.has(nodeId);) {
      seen.add(nodeId)
      for (const key of this.keysByNode.get(nodeId) ?? []) this.invalidate(key)
      this.patternSourceChanged(nodeId)
      nodeId = graph.getNode(nodeId)?.parentId ?? null
    }
  }

  private patternSourceChanged(sourceId: string | null): void {
    if (!sourceId || this.keysByPatternSource.targetCount === 0) {
      return
    }
    for (const key of this.keysByPatternSource.targetsOf(sourceId)) {
      this.invalidate(key)
    }
  }

  private everythingChanged(): void {
    this.idle.clear()
    for (const key of this.watched.keys()) this.invalidate(key)
  }

  private invalidate(key: string): void {
    const entry = this.watched.get(key)
    if (!entry) {
      this.idle.delete(key)
      return
    }
    entry.stale = true
    this.queue(key, this.settleMs)
  }

  /** Asks for a thumbnail in `delayMs`, at once or once edits pause; constant time, however many wait. */
  private queue(key: string, delayMs: number): void {
    const now = this.now()
    let readyAt = now
    // An edit waits for edits to pause, and another pushes it back; a new watch never brings an
    // edited thumbnail forward.
    if (delayMs > 0 || this.waiting.has(key)) {
      readyAt = Math.max(this.waiting.get(key) ?? now, now + delayMs)
      this.due.delete(key)
      this.waiting.set(key, readyAt)
    } else {
      this.due.add(key)
    }
    // Drawing between frames already continues until nothing is due.
    if (this.cancelFrame) return
    this.wakeAt(readyAt)
  }

  /** Makes sure a slice runs by `time`, keeping a delay already set to run no later. */
  private wakeAt(time: number): void {
    if (this.cancelDelay && this.delayedUntil <= time) return
    this.drawAfter(Math.max(0, time - this.now()))
  }

  /** Moves the edited thumbnails whose pause is over to those due. */
  private promoteWaiting(): void {
    const now = this.now()
    for (const [key, readyAt] of this.waiting) {
      if (readyAt > now) continue
      this.waiting.delete(key)
      this.due.add(key)
    }
  }

  /** Waits for the earliest edited thumbnail, once nothing else is due. */
  private wakeForWaiting(): void {
    let earliest = Infinity
    for (const readyAt of this.waiting.values()) earliest = Math.min(earliest, readyAt)
    if (earliest !== Infinity) this.wakeAt(earliest)
  }

  private drawAfter(delayMs: number): void {
    this.cancelDelay?.()
    this.delayedUntil = this.now() + delayMs
    this.cancelDelay = this.delay(() => {
      this.cancelDelay = null
      this.delayedUntil = Infinity
      this.drawSlice()
    }, delayMs)
  }

  private drawSlice(): void {
    this.cancelFrame = null
    if (this.due.size + this.waiting.size === 0) return
    // An edit in progress, or a canvas not yet up, is waited out.
    if (this.host.isInteractiveEditing() || !this.host.renderer) {
      this.drawAfter(this.settleMs)
      return
    }
    this.promoteWaiting()
    const start = this.now()
    const findSource = createPatternSourceLookup(this.host.graph)
    for (const key of this.due) {
      this.drawKey(key, findSource)
      if (this.now() - start >= this.budgetMs) break
    }
    if (this.due.size > 0) this.cancelFrame = this.frame(() => this.drawSlice())
    else this.wakeForWaiting()
  }

  private drawKey(key: string, findSource: PatternSourceLookup): void {
    this.due.delete(key)
    this.waiting.delete(key)
    const entry = this.watched.get(key)
    if (!entry) return
    entry.thumbnail = this.draw(entry.request)
    entry.stale = false
    this.keysByPatternSource.forgetTarget(key)
    for (const sourceId of patternSourcesDrawnWith(
      this.host.graph,
      entry.request.nodeId,
      findSource
    )) {
      this.keysByPatternSource.add(sourceId, key)
    }
    for (const listener of entry.listeners) listener(entry.thumbnail)
  }

  private draw({ nodeId, size }: LayerThumbnailRequest): LayerThumbnail | null {
    const { graph, renderer } = this.host
    const pageId = graph.getNode(nodeId) ? findPageId(graph, nodeId) : null
    const bounds = pageId ? exportBounds(graph, [nodeId]) : null
    if (!renderer || !pageId || !bounds) return null
    const longest = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
    if (!(longest > 0)) return null
    try {
      const pixels = renderNodesToPixels(renderer.ck, renderer, graph, pageId, [nodeId], {
        scale: size / longest
      })
      return pixels ? { pixels, bounds } : null
    } catch (error) {
      console.warn('[Thumbnails] Could not draw a layer', nodeId, error)
      return null
    }
  }

  private cancelScheduled(): void {
    this.cancelDelay?.()
    this.cancelDelay = null
    this.delayedUntil = Infinity
    this.cancelFrame?.()
    this.cancelFrame = null
  }
}
