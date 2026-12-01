import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { SPEC_WIDTH, specFrameFields } from '@open-pencil/scene-graph/generated'
import { readSpec, withSpec } from '@open-pencil/scene-graph/specs'

import { readElementProps, specPropsSchema } from './schema'
import type { TreeNode } from './tree'

/**
 * `<Spec markdown="# Title">`: a Markdown document on the canvas, drawn as one layer per block.
 * Rendering makes the spec with its Markdown; the engine's `spec` service draws its blocks.
 */
export const SPEC_ELEMENT = 'spec'

/** The spec an element describes, with `layer`'s fields and its Markdown, its blocks not drawn yet. */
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
    ...layer,
    pluginData: withSpec({ pluginData: [] }, { source: props.markdown ?? '' })
  })
}

/** A spec's own props as `<Spec>` writes them, after its name and position: its width and Markdown. */
export function specProps(node: SceneNode): Array<[string, unknown]> {
  const props: Array<[string, unknown]> = []
  if (node.width !== SPEC_WIDTH) props.push(['w', node.width])
  props.push(['markdown', readSpec(node)?.source ?? ''])
  return props
}
