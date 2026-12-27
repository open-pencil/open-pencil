import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { SPEC_WIDTH, specFrameFields } from '@open-pencil/scene-graph/generated'
import { joinSpecBlocks, specBlockLayers } from '@open-pencil/scene-graph/specs'

import { readElementProps, specPropsSchema } from './schema'
import type { TreeNode } from './tree'

/**
 * `<Spec markdown="# Title">`: a Markdown document on the canvas, drawn as one layer per block.
 * Rendering makes the spec; the engine's `spec` service draws its Markdown as its blocks.
 */
export const SPEC_ELEMENT = 'spec'

/** The spec an element describes, with `layer`'s fields, its blocks not drawn yet. */
export function renderSpecNode(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  layer: Partial<SceneNode>
): SceneNode {
  const props = readElementProps(specPropsSchema, tree.props)
  return graph.createNode('SPEC', parentId, {
    name: 'Spec',
    width: props.w ?? SPEC_WIDTH,
    height: 1,
    ...specFrameFields(),
    ...layer
  })
}

/**
 * A spec's own props as `<Spec>` writes them, after its name and position: its width and its
 * Markdown, `markdown` where the exporter read it, otherwise what its blocks recorded.
 */
export function specProps(
  graph: SceneGraph,
  node: SceneNode,
  markdown?: string
): Array<[string, unknown]> {
  const props: Array<[string, unknown]> = []
  if (node.width !== SPEC_WIDTH) props.push(['w', node.width])
  const recorded = () => joinSpecBlocks(specBlockLayers(graph, node).map(({ block }) => block))
  props.push(['markdown', markdown ?? recorded()])
  return props
}
