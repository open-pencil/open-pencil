import type { ElementNode, Node } from 'comark/core'

import {
  instanceKey,
  SPEC_BUNDLE_FORMAT,
  type SpecBundle,
  type SpecBundleTable,
  type SpecBundleValue
} from '@open-pencil/comark'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToHex8 } from '@open-pencil/scene-graph/color'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import { specBlockLayers } from '@open-pencil/scene-graph/specs'
import { lookupVariable, resolveVariableForNode } from '@open-pencil/scene-graph/variables'

import { isMarkdownElement, markdownAttribute, markdownChildren } from '#core/text/markdown/tree'

import { componentProps, readSpecMarkdown } from './layers'
import { parseSpecBlock, parseSpecBlocks } from './parse'
import { tokenValueOf, type TokenValue } from './tokens/inline'
import { SPEC_TOKENS_COMPONENT, tokenTable } from './tokens/table'

/** Draws a layer as a PNG, as the spec bundle shows an instance; null when it cannot. */
export type SpecBundleImage = (layerId: string) => Promise<Uint8Array | null>

function bundleValue(value: TokenValue): SpecBundleValue {
  return value.color ? { text: value.text, color: colorToHex8(value.color) } : { text: value.text }
}

/** Every element of `nodes` and their children named `tag`. */
function elementsNamed(nodes: readonly Node[], tag: string): ElementNode[] {
  return nodes.flatMap((node) => {
    if (!isMarkdownElement(node)) return []
    const inner = elementsNamed(markdownChildren(node), tag)
    return node[0] === tag ? [node, ...inner] : inner
  })
}

/**
 * `spec` as a page outside the editor renders it with `@open-pencil/comark`: its Markdown, the
 * values its tokens show in the spec's mode, its token tables, and each instance block drawn by
 * `image`, as a `data:` URL.
 */
export async function exportSpecBundle(
  graph: SceneGraph,
  spec: SceneNode,
  image: SpecBundleImage
): Promise<SpecBundle> {
  const markdown = await readSpecMarkdown(graph, spec)
  const trees = (await parseSpecBlocks(markdown)).flatMap((block) =>
    block.node ? [block.node] : []
  )

  const tokens: Record<string, SpecBundleValue> = {}
  for (const token of elementsNamed(trees, 'token')) {
    const name = markdownAttribute(token, 'name')
    const found = name ? lookupVariable(graph, name) : null
    if (!name || found?.kind !== 'found') continue
    const value = resolveVariableForNode(graph, spec.id, found.value.id)
    tokens[name] = bundleValue(tokenValueOf(found.value, value))
  }

  const tables: Record<string, SpecBundleTable> = {}
  for (const block of elementsNamed(trees, SPEC_TOKENS_COMPONENT)) {
    const collection = markdownAttribute(block, 'collection')
    const table = collection ? tokenTable(graph, collection) : null
    if (!collection || !table) continue
    tables[collection] = {
      name: table.name,
      modes: table.modes,
      rows: table.rows.map((row) => ({ name: row.name, values: row.values.map(bundleValue) }))
    }
  }

  const instances: Record<string, string> = {}
  for (const { layer, block } of specBlockLayers(graph, spec)) {
    if (block.kind !== 'instance' || layer.type !== 'INSTANCE') continue
    const { node } = await parseSpecBlock(block.source)
    const png = node ? await image(layer.id) : null
    if (node && png) instances[instanceKey(componentProps(node))] = imageDataURL(png)
  }

  return { format: SPEC_BUNDLE_FORMAT, markdown, tokens, tables, instances }
}
