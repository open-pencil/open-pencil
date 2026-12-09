import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { RelativeSize, SceneNode } from '@open-pencil/scene-graph'
import type { SavedRelativeSizes } from '@open-pencil/scene-graph/layout'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'

import { readNodeChangePluginData } from './plugin-data'

/** How far a saved size may drift, as a file's 32-bit floats round it, and still match. */
const SIZE_TOLERANCE = 0.01

function matching(
  saved: SavedRelativeSizes[keyof SavedRelativeSizes],
  size: number | undefined
): RelativeSize | null {
  if (!saved || size === undefined || Math.abs(saved.size - size) > SIZE_TOLERANCE) return null
  return { percent: saved.percent, basis: saved.basis }
}

/**
 * A record's relative sizes. Figma keeps only the size, as fixed; OpenPencil's plugin data keeps
 * the share beside the size it laid out at. A share counts while the record's size still is that
 * size; once someone resized the layer in Figma, the size is its own.
 */
export function extractRelativeSizes(
  nc: NodeChange
): Pick<SceneNode, 'relativeWidth' | 'relativeHeight'> {
  const saved = readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.relativeSize)
  return {
    relativeWidth: matching(saved?.width, nc.size?.x),
    relativeHeight: matching(saved?.height, nc.size?.y)
  }
}

/** Writes a layer's relative sizes as plugin data, each with the size it laid out at. */
export function serializeRelativeSizes(node: SceneNode): void {
  const saved: SavedRelativeSizes = {}
  if (node.relativeWidth) saved.width = { ...node.relativeWidth, size: node.width }
  if (node.relativeHeight) saved.height = { ...node.relativeHeight, size: node.height }
  node.pluginData = withPluginData(
    node.pluginData,
    OPEN_PENCIL_PLUGIN_DATA.relativeSize,
    saved.width || saved.height ? saved : undefined
  )
}
