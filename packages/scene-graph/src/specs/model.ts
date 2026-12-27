import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData, withoutPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { SpecBlock } from './schema'

type WithPluginData = Pick<SceneNode, 'pluginData'>

/** Whether a spec is a DESIGN.md, whose front matter keeps the document's tokens in step. */
export function isDesignSystemSpec(node: WithPluginData): boolean {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.designSystem) === true
}

/** The spec's plugin data marked as a DESIGN.md, or no longer one. */
export function withDesignSystem(node: WithPluginData, on: boolean): SceneNode['pluginData'] {
  return on
    ? withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.designSystem, true)
    : withoutPluginData(node.pluginData, [OPEN_PENCIL_PLUGIN_DATA.designSystem])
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
  // A block keeps its first line's indent and its last line's spaces, as code needs.
  const sources = blocks
    .map((block) => block.source.replace(/(?:\n[ \t]*)+$/, ''))
    .filter((source) => source.trim() !== '')
  return sources.length > 0 ? `${sources.join('\n\n')}\n` : ''
}
