import { compact, uniq } from 'es-toolkit'

import { elementProps } from '@open-pencil/comark'
import { SPEC_ELEMENT, type TreeNode } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/** What an instance's props name its component by, as `<Instance>` reads them. */
function componentRef(props: Record<string, unknown>): string | null {
  const ref = props.component ?? props.componentId ?? props.of
  return typeof ref === 'string' ? ref : null
}

/** The component names instance blocks in a spec's Markdown give. */
async function specInstanceRefs(markdown: string): Promise<string[]> {
  const { parseSpecBlocks } = await import('#core/specs')
  const blocks = await parseSpecBlocks(markdown)
  return blocks.flatMap((block) =>
    block.kind === 'instance' && block.node ? (componentRef(elementProps(block.node)) ?? []) : []
  )
}

async function instanceRefs(tree: TreeNode, refs: string[]): Promise<void> {
  if (tree.type === 'instance') {
    const ref = componentRef(tree.props)
    if (ref) refs.push(ref)
  } else if (tree.type === SPEC_ELEMENT && typeof tree.props.markdown === 'string') {
    for (const ref of await specInstanceRefs(tree.props.markdown)) refs.push(ref)
  }
  for (const child of tree.children) if (typeof child !== 'string') await instanceRefs(child, refs)
}

/**
 * The component `<Instance>` finds for `ref` in `nodes`, in its order: by ID, then the first
 * component of that name, then the first set.
 */
function componentFor(source: SceneGraph, nodes: readonly SceneNode[], ref: string) {
  const byId = source.getNode(ref)
  if (byId?.type === 'COMPONENT' || byId?.type === 'COMPONENT_SET') return byId.id
  const named = (type: SceneNode['type']) =>
    nodes.find((node) => node.type === type && node.name === ref)?.id
  return named('COMPONENT') ?? named('COMPONENT_SET')
}

/**
 * The document's components that instances in `tree` name by ID or name, a `<Spec>`'s instance
 * blocks included, so a preview drawn on part of the document can draw them as the tool will.
 * Of components that share a name, only the one the tool finds is named.
 */
export async function namedComponents(source: SceneGraph, tree: TreeNode): Promise<string[]> {
  const refs: string[] = []
  await instanceRefs(tree, refs)
  if (refs.length === 0) return []
  const nodes = [...source.getAllNodes()]
  return compact(uniq(refs).map((ref) => componentFor(source, nodes, ref)))
}
