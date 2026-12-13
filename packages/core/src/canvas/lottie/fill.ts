import type { ManagedSkottieAnimation, Paint } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageFillMatrix } from '@open-pencil/scene-graph/images'
import { lottieFrameAt, type LottiePaint } from '@open-pencil/scene-graph/lottie'
import { isPluginDataEntry, OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'

import { ResourceCache } from '#core/cache/resource'
import { makeLottiePlayer } from '#core/canvas/lottie/poster'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { readLottieSource } from '#core/io/formats/lottie/source'

/** Lottie files kept loaded between frames, by their hash: one per animation a page plays. */
const MAX_PLAYERS = 16

/** Lottie entries kept read, by their stored text, so a frame does not parse plugin data again. */
const MAX_READ_ENTRIES = 64

/** What a renderer keeps of the Lottie animations it plays. */
export interface LottieCache {
  /** Each stored file loaded into Skottie, or null for one that does not play. */
  players: ResourceCache<string, ManagedSkottieAnimation | null>
  read: ResourceCache<string, LottiePaint | null>
}

export function createLottieCache(): LottieCache {
  return {
    players: new ResourceCache({ maxEntries: MAX_PLAYERS, dispose: (player) => player?.delete() }),
    read: new ResourceCache({ maxEntries: MAX_READ_ENTRIES })
  }
}

export function releaseLottieCache(cache: LottieCache): void {
  cache.players.clear()
  cache.read.clear()
}

/**
 * The animation `paint` of `node` plays, as `lottieOfPaint` reads it, with each stored entry
 * parsed once while the renderer keeps it.
 */
export function drawnLottieOf(r: SkiaRenderer, node: SceneNode, paint: Fill): LottiePaint | null {
  if (paint.type !== 'IMAGE' || !paint.imageHash) return null
  for (const entry of node.pluginData) {
    if (!isPluginDataEntry(entry, OPEN_PENCIL_PLUGIN_DATA.lottie)) continue
    let lottie = r.lotties.read.get(entry.value)
    if (lottie === undefined) {
      lottie = OPEN_PENCIL_PLUGIN_DATA.lottie.decode(entry.value) ?? null
      r.lotties.read.set(entry.value, lottie)
    }
    if (lottie?.image === paint.imageHash) return lottie
  }
  return null
}

/** The stored file `source` loaded into Skottie, once while the renderer keeps it. */
function playerOf(
  r: SkiaRenderer,
  graph: SceneGraph,
  source: string
): ManagedSkottieAnimation | null {
  let player = r.lotties.players.get(source)
  if (player !== undefined) return player
  const bytes = graph.images.get(source)
  const read = bytes ? readLottieSource(bytes) : null
  player = read ? makeLottiePlayer(r.ck, read.json) : null
  // A player the cache cannot keep is drawn this once and freed by the next frame's.
  r.lotties.players.set(source, player)
  return player
}

/**
 * Sets `paint`'s shader to the frame `lottie` shows at the moment the layer is drawn at, placed
 * in the layer's box as its image would be, and returns whether it did. A layer drawn outside a
 * playing timeline shows the frame its animation shows at the timeline's start.
 */
export function applyLottieFill(
  r: SkiaRenderer,
  lottie: LottiePaint,
  fill: Fill,
  node: SceneNode,
  graph: SceneGraph,
  paint: Paint
): boolean {
  const player = playerOf(r, graph, lottie.source)
  if (!player) return false
  const { width, height } = lottie
  // Skottie counts frames from the animation's in point.
  player.seekFrame(lottieFrameAt(lottie, r.layerTime ?? 0) - lottie.inPoint)
  const recorder = new r.ck.PictureRecorder()
  let picture
  try {
    player.render(
      recorder.beginRecording(r.ck.LTRBRect(0, 0, width, height)),
      r.ck.LTRBRect(0, 0, width, height)
    )
    picture = recorder.finishRecordingAsPicture()
  } finally {
    recorder.delete()
  }
  const tile = fill.imageScaleMode === 'TILE' ? r.ck.TileMode.Repeat : r.ck.TileMode.Decal
  const shader = picture.makeShader(
    tile,
    tile,
    r.ck.FilterMode.Linear,
    imageFillMatrix(fill, node, width, height),
    r.ck.LTRBRect(0, 0, width, height)
  )
  paint.setShader(shader)
  shader.delete()
  picture.delete()
  return true
}
