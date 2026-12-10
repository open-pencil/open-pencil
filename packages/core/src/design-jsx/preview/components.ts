import { SPEC_ELEMENT, type TreeNode } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'

async function instanceRefs(tree: TreeNode, refs: Set<string>): Promise<void> {
  if (tree.type === 'instance') {
    const ref = tree.props.component ?? tree.props.componentId ?? tree.props.of
    if (typeof ref === 'string') refs.add(ref)
  } else if (tree.type === SPEC_ELEMENT && typeof tree.props.markdown === 'string') {
    const { specInstanceComponents } = await import('#core/specs')
    for (const ref of await specInstanceComponents(tree.props.markdown)) refs.add(ref)
  }
  for (const child of tree.children) if (typeof child !== 'string') await instanceRefs(child, refs)
}

/**
 * The document's components that instances in `tree` name by ID or name, a `<Spec>`'s instance
 * blocks included, so a preview drawn on part of the document can draw them as the tool will.
 * Every component of a name is included; the preview keeps the document's order, so a name finds
 * the one the tool finds.
 */
export async function namedComponents(source: SceneGraph, tree: TreeNode): Promise<string[]> {
  const refs = new Set<string>()
  await instanceRefs(tree, refs)
  if (refs.size === 0) return []
  const found: string[] = []
  for (const node of source.getAllNodes()) {
    if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') continue
    if (refs.has(node.id) || refs.has(node.name)) found.push(node.id)
  }
  return found
}
