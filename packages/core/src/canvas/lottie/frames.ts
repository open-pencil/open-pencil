import type { Canvas, CanvasKit, ManagedSkottieAnimation } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isLottieModified, readLottie, type Lottie } from '@open-pencil/scene-graph/lottie'

import { ResourceCache } from '#core/cache/resource'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { readLottieSource } from '#core/io/formats/lottie/source'

/**
 * Lottie files kept loaded into Skottie between frames, by their hash: one per animation shown,
 * so a page showing up to this many reuses each player every frame.
 */
const MAX_PLAYERS = 64

/** What one graph's marked frames draw: each as its file, or, edited or not one, as its layers. */
interface GraphFrames {
  /** The mark of each frame drawn as its file, null for one drawn as its layers. */
  byNode: Map<string, Lottie | null>
  unobserve: () => void
}

/**
 * What a renderer keeps to draw Lottie frames as their files: each file loaded into Skottie once,
 * and, per graph, which frames are still as imported. A change to a frame or anything inside it
 * reads it again, as an edit may make it the layers' to draw.
 */
export class LottieFrames {
  private readonly players: ResourceCache<string, ManagedSkottieAnimation | null>
  private readonly graphs = new WeakMap<SceneGraph, GraphFrames>()
  /** Held weakly, so a renderer that outlives the graphs it drew does not keep them alive. */
  private readonly watched = new Set<WeakRef<GraphFrames>>()

  constructor(private readonly ck: CanvasKit) {
    this.players = new ResourceCache({
      maxEntries: MAX_PLAYERS,
      dispose: (player) => player?.delete()
    })
  }

  /** The mark of a frame drawn as the file it was imported from; null for any other layer. */
  drawnMark(graph: SceneGraph, node: SceneNode): Lottie | null {
    const entry = this.entryOf(graph)
    const known = entry.byNode.get(node.id)
    if (known !== undefined) return known
    const stored = graph.getNode(node.id) ?? node
    const lottie = readLottie(stored)
    const drawn = lottie && !isLottieModified(graph, stored) ? lottie : null
    entry.byNode.set(node.id, drawn)
    return drawn
  }

  /** The file `lottie` came from loaded into Skottie, once; null when Skottie cannot play it. */
  player(graph: SceneGraph, lottie: Lottie): ManagedSkottieAnimation | null {
    const known = this.players.get(lottie.source)
    if (known !== undefined) return known
    const bytes = graph.images.get(lottie.source)
    // A file still on its way, as from a collaborator, is looked for again on the next frame.
    if (!bytes) return null
    const source = readLottieSource(bytes)
    const player = source ? this.ck.MakeManagedAnimation(JSON.stringify(source.animation)) : null
    this.players.set(lottie.source, player)
    return player
  }

  /**
   * Whether `lottie`'s file plays, without loading it: as known once loaded, else whether the
   * document holds it yet, which drawing then loads.
   */
  playable(graph: SceneGraph, lottie: Lottie): boolean {
    const known = this.players.peek(lottie.source)
    return known === undefined ? graph.images.has(lottie.source) : known !== null
  }

  /** Lets go of every player and stops watching every graph. */
  dispose(): void {
    this.players.clear()
    for (const ref of this.watched) ref.deref()?.unobserve()
    this.watched.clear()
  }

  private entryOf(graph: SceneGraph): GraphFrames {
    const known = this.graphs.get(graph)
    if (known) return known
    const entry: GraphFrames = { byNode: new Map(), unobserve: () => undefined }
    // A frame is read again when it or a layer inside it is about to change.
    const changed = (node: SceneNode) => {
      for (let at: SceneNode | undefined = node; at; at = graph.getNode(at.parentId ?? ''))
        entry.byNode.delete(at.id)
    }
    entry.unobserve = graph.observeNodeChanges({
      before: changed,
      created: changed,
      previewed: changed
    })
    this.graphs.set(graph, entry)
    this.watched.add(new WeakRef(entry))
    return entry
  }
}

/** Each renderer's Lottie frames, made as it first draws one. */
const rendererFrames = new WeakMap<SkiaRenderer, LottieFrames>()

function framesOf(r: SkiaRenderer): LottieFrames {
  let frames = rendererFrames.get(r)
  if (!frames) {
    frames = new LottieFrames(r.ck)
    rendererFrames.set(r, frames)
  }
  return frames
}

/**
 * Whether the layer `nodeId` is a Lottie frame `r` draws as its file, whose layers it does not
 * draw, so nothing needs to know where they move.
 */
export function drawnAsFile(r: SkiaRenderer, graph: SceneGraph, nodeId: string): boolean {
  const node = graph.getNode(nodeId)
  if (!node || node.pluginData.length === 0) return false
  const frames = framesOf(r)
  const lottie = frames.drawnMark(graph, node)
  // A file that does not play yet, as one still loading, leaves the layers to move.
  return lottie !== null && frames.playable(graph, lottie)
}

/** Lets go of what a renderer kept to draw Lottie frames, as it is destroyed. */
export function releaseLottieFrames(r: SkiaRenderer): void {
  rendererFrames.get(r)?.dispose()
  rendererFrames.delete(r)
}

/**
 * Draws a marked frame that is still as imported as its file does, at the moment its timeline is
 * at, in place of its layers, which stay for selecting and editing. Skottie counts frames from
 * the animation's in point, where the frame's timeline starts. False for any other layer, or a
 * file Skottie cannot play, whose layers are drawn instead.
 */
export function drawLottieFrame(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  moments: ReadonlyMap<string, number> | undefined
): boolean {
  // Most layers keep no plugin data, and none of those is a Lottie frame.
  if (node.pluginData.length === 0) return false
  const frames = framesOf(r)
  const lottie = frames.drawnMark(graph, node)
  const player = lottie && frames.player(graph, lottie)
  if (!lottie || !player) return false
  // The frame around it that plays: a top-level one, or one in a section played in place.
  const playing = moments && graph.closest(node.id, ({ id }) => moments.has(id))
  const time = (playing && moments.get(playing.id)) ?? 0
  player.seekFrame(time * lottie.frameRate)
  player.render(canvas, r.ck.LTRBRect(0, 0, node.width, node.height))
  return true
}
