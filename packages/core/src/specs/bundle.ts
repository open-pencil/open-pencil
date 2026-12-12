import type { ElementNode, Node } from 'comark/core'

import {
  elementProps,
  instanceKey,
  SPEC_BUNDLE_FORMAT,
  type SpecBundle,
  type SpecBundleTable,
  type SpecBundleValue
} from '@open-pencil/comark'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { colorToHex8 } from '@open-pencil/scene-graph/color'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import { joinSpecBlocks, specBlockLayers } from '@open-pencil/scene-graph/specs'
import { lookupVariable, resolveVariableForNode } from '@open-pencil/scene-graph/variables'

import { isMarkdownElement, markdownAttribute, markdownChildren } from '#core/text/markdown/tree'

import { blockLayerMarkdown, readSpecMarkdown } from './layers'
import { parseSpecBlock, parseSpecBlocks, rewrittenBlockMarkdown } from './parse'
import { tokenValueOf, variableTokenName, type TokenValue } from './tokens/inline'
import { referencedVariable, SPEC_TOKEN_REFERENCE, SPEC_TOKEN_TAG } from './tokens/reference'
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
 * A block's tree with each `{colors.primary}` reference that names a variable written as the
 * `:token` of that variable, which a page outside the editor reads; the same tree when it holds
 * none. A reference no variable answers to stays as written.
 */
function namedReferences(graph: SceneGraph, node: ElementNode): ElementNode {
  const variableOf = ([tag, attributes]: ElementNode) => {
    const reference = attributes[SPEC_TOKEN_REFERENCE]
    return tag === SPEC_TOKEN_TAG && typeof reference === 'string'
      ? referencedVariable(graph, reference)
      : null
  }
  const holdsOne = (element: ElementNode): boolean =>
    variableOf(element) !== null ||
    markdownChildren(element).some((child) => isMarkdownElement(child) && holdsOne(child))
  const visit = (element: ElementNode): ElementNode => {
    const variable = variableOf(element)
    if (variable) return [element[0], { name: variableTokenName(graph, variable) }]
    const [tag, attributes, ...children] = element
    return [
      tag,
      attributes,
      ...children.map((child) => (isMarkdownElement(child) ? visit(child) : child))
    ]
  }
  return holdsOne(node) ? visit(node) : node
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
  // Renderers outside the editor read tokens by name, so references are written as tokens.
  const blocks = await Promise.all(
    (await parseSpecBlocks(await readSpecMarkdown(graph, spec))).map(async (block) => {
      const node = block.node ? namedReferences(graph, block.node) : null
      if (!node || node === block.node) return block
      return { ...block, node, source: await rewrittenBlockMarkdown(node, block.source) }
    })
  )
  const markdown = joinSpecBlocks(blocks)
  const trees = blocks.flatMap((block) => (block.node ? [block.node] : []))

  // Built as entries, so a name such as `__proto__` is a key like any other.
  const tokens = elementsNamed(trees, 'token').flatMap((token): [string, SpecBundleValue][] => {
    const name = markdownAttribute(token, 'name')
    const found = name ? lookupVariable(graph, name) : null
    if (!name || found?.kind !== 'found') return []
    const value = resolveVariableForNode(graph, spec.id, found.value.id)
    return [[name, bundleValue(tokenValueOf(found.value, value))]]
  })

  const tables = elementsNamed(trees, SPEC_TOKENS_COMPONENT).flatMap(
    (block): [string, SpecBundleTable][] => {
      const collection = markdownAttribute(block, 'collection')
      const table = collection ? tokenTable(graph, collection) : null
      if (!collection || !table) return []
      const rows = table.rows.map((row) => ({
        name: row.name,
        values: row.values.map(bundleValue)
      }))
      return [[collection, { name: table.name, modes: table.modes, rows }]]
    }
  )

  // Each instance is keyed by the Markdown the bundle carries for it, which follows its edits.
  const instances: [string, string][] = []
  for (const { layer, block } of specBlockLayers(graph, spec)) {
    if (block.kind !== 'instance' || layer.type !== 'INSTANCE') continue
    const { node } = await parseSpecBlock(await blockLayerMarkdown(graph, layer))
    const png = node ? await image(layer.id) : null
    if (node && png) instances.push([instanceKey(elementProps(node)), imageDataURL(png)])
  }

  return {
    format: SPEC_BUNDLE_FORMAT,
    markdown,
    tokens: Object.fromEntries(tokens),
    tables: Object.fromEntries(tables),
    instances: Object.fromEntries(instances)
  }
}
