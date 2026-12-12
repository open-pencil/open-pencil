import { componentNamesIn, SPEC_ELEMENT, type TreeNode } from '@open-pencil/design-jsx'
import type { SceneGraph } from '@open-pencil/scene-graph'

/** The `<Instance>` elements each `<Spec>` in `tree` draws its instance blocks as. */
async function specInstances(
  tree: TreeNode,
  instances = new Map<TreeNode, TreeNode[]>()
): Promise<Map<TreeNode, TreeNode[]>> {
  if (tree.type === SPEC_ELEMENT && typeof tree.props.markdown === 'string') {
    const { specInstanceElements } = await import('#core/specs')
    instances.set(tree, await specInstanceElements(tree.props.markdown))
  }
  for (const child of tree.children)
    if (typeof child !== 'string') await specInstances(child, instances)
  return instances
}

/**
 * The document's components `tree` may use, as the render order reads them: those its instances
 * and a `<Spec>`'s instance blocks name, and those their properties' text values name, as a swap
 * may. A preview drawn on part of the document copies them in so it draws as the tool will.
 * Every component of a name is included; the preview keeps the document's order, so a name finds
 * the one the tool finds.
 */
export async function namedComponents(source: SceneGraph, tree: TreeNode): Promise<string[]> {
  const names = new Set(componentNamesIn(tree, await specInstances(tree)))
  if (names.size === 0) return []
  const found: string[] = []
  for (const node of source.getAllNodes()) {
    if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') continue
    if (names.has(node.id) || names.has(node.name)) found.push(node.id)
  }
  return found
}
