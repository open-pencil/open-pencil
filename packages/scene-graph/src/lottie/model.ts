import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { mapValues } from 'es-toolkit'

import { canonical } from '../icons/glyph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode, VectorNetwork } from '../types'
import type { Lottie } from './schema'

/** What reading a Lottie frame's layers needs of a graph. */
interface LottieGraph {
  getChildren(id: string): SceneNode[]
}

/** The Lottie animation a frame was imported from, or null when it is not one. */
export function readLottie(node: SceneNode): Lottie | null {
  const lottie = readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.lottie)
  return lottie && !lottie.detached ? lottie : null
}

/** The node's plugin data with the Lottie mark set, or removed when null. */
export function withLottie(node: SceneNode, lottie: Lottie | null): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.lottie, lottie ?? undefined)
}

/** The stored files a Lottie frame keeps: the file it was imported from. */
export function lottieSourceImages(node: SceneNode): string[] {
  const lottie = readLottie(node)
  return lottie ? [lottie.source] : []
}

/** Where a path's points and handles are, leaving out how they were last edited. */
function pathDescription(network: VectorNetwork) {
  return {
    vertices: network.vertices.map(({ x, y }) => [x, y]),
    segments: network.segments.map(({ start, end, tangentStart, tangentEnd }) => [
      start,
      end,
      tangentStart,
      tangentEnd
    ]),
    // A region's own paints, which a script can set, as it draws with them.
    regions: network.regions.map(({ loops, windingRule, fills }) => ({
      loops,
      windingRule,
      ...(fills && fills.length > 0 && { fills })
    }))
  }
}

/** A layer's tracks, a shape's keyframes by where their points are. */
function tracksDescription(tracks: SceneNode['keyframeTracks']) {
  return mapValues(tracks, (track) => ({
    ...track,
    keyframes: track.keyframes.map((keyframe) =>
      keyframe.value.type === 'PATH'
        ? { ...keyframe, value: pathDescription(keyframe.value.value) }
        : keyframe
    )
  }))
}

/** What a layer looks like and how it moves, leaving out its name and where it is kept. */
function describe(graph: LottieGraph, node: SceneNode, root: boolean): unknown {
  return {
    type: node.type,
    // Where the frame is placed and how it is turned or flipped is the document's, not the file's.
    ...(!root && {
      x: node.x,
      y: node.y,
      rotation: node.rotation,
      // Only when it has one, so animations imported before layers could skew still match.
      ...(node.skew !== 0 && { skew: node.skew }),
      flipX: node.flipX,
      flipY: node.flipY
    }),
    width: node.width,
    height: node.height,
    opacity: node.opacity,
    visible: node.visible,
    clipsContent: node.clipsContent,
    fills: node.fills,
    strokes: node.strokes,
    strokeWeight: node.strokeWeight,
    strokeCap: node.strokeCap,
    strokeJoin: node.strokeJoin,
    dashPattern: node.dashPattern,
    effects: node.effects,
    blendMode: node.blendMode,
    isMask: node.isMask,
    maskType: node.maskType,
    cornerRadius: node.cornerRadius,
    vectorNetwork: node.vectorNetwork && pathDescription(node.vectorNetwork),
    // A shape keyframe is read back onto the path, so it is described by its points alone.
    keyframeTracks: tracksDescription(node.keyframeTracks),
    motionPresets: node.motionPresets,
    timeline: node.timeline,
    children: graph.getChildren(node.id).map((child) => describe(graph, child, false))
  }
}

/**
 * A fingerprint of what a Lottie frame draws and how it moves: its layers, their paints, shapes,
 * and tracks, and its timeline. Moving or renaming the frame leaves it as it was.
 */
export function lottieFingerprint(graph: LottieGraph, frame: SceneNode): string {
  const description = JSON.stringify(canonical(describe(graph, frame, true)))
  return bytesToHex(sha256(utf8ToBytes(description))).slice(0, 32)
}

/** Whether a Lottie frame's layers or tracks were edited since it was imported. */
export function isLottieModified(graph: LottieGraph, frame: SceneNode): boolean {
  const lottie = readLottie(frame)
  return lottie !== null && lottieFingerprint(graph, frame) !== lottie.fingerprint
}
