import { sortBy } from 'es-toolkit'

import { elementProps } from '@open-pencil/comark'
import { componentReferences, Instance, type TreeNode } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { parseSpecBlocks } from './parse'

/** A component the `/` menu offers as an instance block. */
export interface SpecComponent {
  id: string
  name: string
  /** What the block's `component` attribute names it by. */
  of: string
}

/** Whether a layer is a component an instance block names: a set, or a component outside one. */
function isNamedComponent(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type === 'COMPONENT_SET') return true
  if (node.type !== 'COMPONENT') return false
  return !node.parentId || graph.getNode(node.parentId)?.type !== 'COMPONENT_SET'
}

/** The document's components an instance block can name, a set standing for its variants, by name. */
export function specComponents(graph: SceneGraph): SpecComponent[] {
  const components = [...graph.getAllNodes()].filter((node) => isNamedComponent(graph, node))
  // One resolver counts the names once for every component.
  const references = componentReferences(graph)
  const named = components.map((node) => {
    const of = references.of(node)
    return { id: node.id, name: node.name, of: typeof of === 'string' ? of : node.id }
  })
  return sortBy(named, ['name'])
}

/** The `<Instance>` elements a spec's instance blocks render as. */
export async function specInstanceElements(markdown: string): Promise<TreeNode[]> {
  const blocks = await parseSpecBlocks(markdown)
  return blocks.flatMap((block) =>
    block.kind === 'instance' && block.node ? [Instance(elementProps(block.node))] : []
  )
}
