import { uniq } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { lottieFingerprint, withLottie, type Lottie } from '@open-pencil/scene-graph/lottie'
import { DEFAULT_MOTION_TIMELINE } from '@open-pencil/scene-graph/motion'
import { isRecord } from '@open-pencil/std/records'

import { IDENTITY_SPACE, type ImportContext, type LottieImportWarning } from './context'
import { writeLayers } from './layers'

export type { LottieImportWarning } from './context'

/** What importing a Lottie animation made, and what it could not bring in. */
export interface LottieImportResult {
  /** The frame the animation became. */
  nodeId: string
  warnings: LottieImportWarning[]
}

/** Where an imported animation goes, and the file it came from. */
export interface LottieImportOptions {
  name: string
  x: number
  y: number
  /**
   * The file as it was read, kept so the frame can be exported or reset as it came. Without it
   * the animation is kept as JSON.
   */
  source?: { bytes: Uint8Array; format: Lottie['format'] }
}

/**
 * A Lottie animation as layers in `parentId` that Motion plays: a frame its size that clips what
 * it shows, with a timeline as long as it runs, holding a frame for each of its layers, stacked
 * as Lottie stacks them. Each layer is centred on its anchor point and placed, turned, and faded
 * as at the animation's first frame, and moves by keyframe tracks timed and eased as its
 * keyframes are. Shapes become vector layers with their fills, strokes, and gradients, and trims
 * become path trims. What has no Motion counterpart yet, such as masks, mattes, text, expressions,
 * and paths that change shape, is reported and left out or kept at its first frame. The frame is
 * marked as the animation, with the file it came from and what was left out.
 */
export function importLottie(
  graph: SceneGraph,
  parentId: string,
  file: unknown,
  options: LottieImportOptions
): LottieImportResult {
  const animation = isRecord(file) ? file : {}
  const warnings: LottieImportWarning[] = []
  const seen = new Set<string>()
  const assets = new Map<string, unknown>()
  for (const asset of Array.isArray(animation.assets) ? animation.assets : [])
    if (isRecord(asset) && typeof asset.id === 'string') assets.set(asset.id, asset)
  const ctx: ImportContext = {
    graph,
    assets,
    warn(layerName, feature, message) {
      const key = `${layerName}|${feature}`
      if (seen.has(key)) return
      seen.add(key)
      warnings.push({ layerName, feature, message })
    },
    storeImage(bytes) {
      const hash = computeImageHash(bytes)
      graph.images.set(hash, bytes)
      return hash
    }
  }
  const frameRate = Number(animation.fr) || 30
  const start = Number(animation.ip) || 0
  const end = typeof animation.op === 'number' ? animation.op : start + frameRate
  const frame = graph.createNode('FRAME', parentId, {
    name: options.name,
    x: options.x,
    y: options.y,
    width: Number(animation.w) || 0,
    height: Number(animation.h) || 0,
    fills: [],
    clipsContent: true,
    timeline: { ...DEFAULT_MOTION_TIMELINE, duration: (end - start) / frameRate, loop: true }
  })
  try {
    writeLayers(
      ctx,
      {
        nodeId: frame.id,
        space: IDENTITY_SPACE,
        timeOf: (at) => (at - start) / frameRate,
        frameRate,
        layerName: options.name,
        compositions: []
      },
      Array.isArray(animation.layers) ? animation.layers : [],
      { inPoint: start, outPoint: end }
    )
  } catch (error) {
    // A file the import cannot finish leaves nothing behind.
    graph.deleteNode(frame.id)
    throw error
  }
  const source = options.source ?? {
    bytes: new TextEncoder().encode(JSON.stringify(animation)),
    format: 'json' as const
  }
  const leftOut = uniq(warnings.map((warning) => warning.feature))
  const imported = graph.getNode(frame.id) ?? frame
  graph.updateNode(frame.id, {
    pluginData: withLottie(imported, {
      source: ctx.storeImage(source.bytes),
      format: source.format,
      frameRate,
      fingerprint: lottieFingerprint(graph, imported),
      ...(leftOut.length > 0 && { leftOut })
    })
  })
  return { nodeId: frame.id, warnings }
}
