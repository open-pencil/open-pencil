import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { SkiaRenderer } from '@open-pencil/core/canvas'
import {
  exportLottieDocument,
  importLottie,
  readLottieSource,
  type LottieSource
} from '@open-pencil/core/io/formats/lottie'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'

/** The Lottie samples the example brings in, as their files are named in `assets`. */
export const SAMPLES = { like: 'TwitterHeart.json', pin: 'PinJump.json' } as const

/** A sample's file, read as the app reads a Lottie file dropped on the canvas. */
export async function readSample(file: string): Promise<LottieSource> {
  const source = readLottieSource(
    new Uint8Array(await readFile(join(import.meta.dir, 'assets', file)))
  )
  if (!source) throw new Error(`${file} is not a Lottie animation`)
  return source
}

/**
 * Exports the layer `nodeId` and its timeline as Lottie JSON, as File › Export does, and reads
 * the file back as one dropped on the canvas would be.
 */
export async function exportedLottie(
  graph: SceneGraph,
  nodeId: string,
  renderer: SkiaRenderer
): Promise<LottieSource> {
  const result = await exportLottieDocument(graph, nodeId, { renderer })
  if (!result) throw new Error('The rings did not export')
  if (result.warnings.length > 0)
    throw new Error(`The rings left out: ${result.warnings.map((w) => w.message).join('; ')}`)
  const source = readLottieSource(new TextEncoder().encode(JSON.stringify(result.animation)))
  if (!source) throw new Error('The exported rings do not read back as Lottie')
  return source
}

/**
 * Puts `source` where the empty frame `slot` stands, in its place among its siblings, named
 * `name` and scaled to the slot's width, then removes the slot. Returns the animation's frame.
 */
export function placeLottie(
  graph: SceneGraph,
  slot: SceneNode,
  source: LottieSource,
  name: string
): SceneNode {
  const parentId = slot.parentId
  if (!parentId) throw new Error(`"${slot.name}" has no parent`)
  const { nodeId } = importLottie(graph, parentId, structuredClone(source.animation), {
    name,
    x: slot.x,
    y: slot.y,
    source
  })
  const index = graph.getChildren(parentId).findIndex((child) => child.id === slot.id)
  graph.insertChildAt(nodeId, parentId, index)
  graph.deleteNode(slot.id)
  const scale = slot.width / source.width
  if (Math.abs(scale - 1) > 1e-6) rescaleNodeTree(graph, nodeId, scale)
  const frame = graph.getNode(nodeId)
  if (!frame) throw new Error(`"${name}" did not import`)
  return frame
}

/** Whether `color` is one of the sample's reds and pinks, which Lumen draws in its violet. */
const isRed = (color: Color) => color.r > 0.6 && color.g < 0.45

/**
 * Paints the layers under `frameId` in `violet` where the file has them red: their fills,
 * strokes, and the colors their tracks pass through. The frame then says it was changed.
 */
export function recolour(graph: SceneGraph, frameId: string, violet: string): void {
  const target = parseColor(violet)
  const swap = (color: Color): Color => (isRed(color) ? { ...target, a: color.a } : color)
  const paint = <T extends Fill>(item: T): T =>
    item.type === 'SOLID' ? { ...item, color: swap(item.color) } : item
  for (const node of graph.getChildren(frameId)) {
    const tracks = node.keyframeTracks
    graph.updateNode(node.id, {
      fills: node.fills.map(paint),
      strokes: node.strokes.map(paint),
      ...(tracks && {
        keyframeTracks: Object.fromEntries(
          Object.entries(tracks).map(([field, track]) => [
            field,
            {
              ...track,
              keyframes: track.keyframes.map((keyframe) =>
                keyframe.value.type === 'COLOR'
                  ? { ...keyframe, value: { ...keyframe.value, value: swap(keyframe.value.value) } }
                  : keyframe
              )
            }
          ])
        )
      })
    })
    recolour(graph, node.id, violet)
  }
}
