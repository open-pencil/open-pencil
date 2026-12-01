import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { SpecBlock, SpecContent } from './schema'

type WithPluginData = Pick<SceneNode, 'pluginData'>

/** A spec's Markdown, or null for a layer that is no spec or keeps none readable. */
export function readSpec(node: WithPluginData): SpecContent | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.spec) ?? null
}

/** The node's plugin data with the spec's Markdown set. */
export function withSpec(node: WithPluginData, content: SpecContent): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.spec, content)
}

/** The block a spec's sublayer draws, or null for any other layer. */
export function readSpecBlock(node: WithPluginData): SpecBlock | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.specBlock) ?? null
}

/** The sublayer's plugin data with the block it draws set. */
export function withSpecBlock(node: WithPluginData, block: SpecBlock): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.specBlock, block)
}

/** A spec's sublayers with the blocks they draw, in order; a sublayer without one is left out. */
export function specBlockLayers(
  graph: SceneGraph,
  spec: SceneNode
): { layer: SceneNode; block: SpecBlock }[] {
  return graph.getChildren(spec.id).flatMap((layer) => {
    const block = readSpecBlock(layer)
    return block ? [{ layer, block }] : []
  })
}

/**
 * Markdown written from blocks, a blank line apart and ending in a newline, as a spec writes
 * its Markdown back after a block is edited.
 */
export function joinSpecBlocks(blocks: readonly Pick<SpecBlock, 'source'>[]): string {
  const sources = blocks.map((block) => block.source.trim()).filter((source) => source !== '')
  return sources.length > 0 ? `${sources.join('\n\n')}\n` : ''
}
