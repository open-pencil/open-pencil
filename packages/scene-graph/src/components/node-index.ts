import type { SceneNode } from '../types'

type NodeMap = ReadonlyMap<string, SceneNode>

/** Whether a layer is a component or a component set. */
function isComponent(node: SceneNode): boolean {
  return node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'
}

/**
 * The document's components and component sets, so listing them after each edit need not read
 * every layer. Built when first asked. A layer stays listed once it was a component, so undo and
 * recovery bringing it back need not list it again.
 */
export class ComponentNodeIndex {
  private readonly ids = new Set<string>()
  private indexed: NodeMap | null = null

  constructor(private readonly nodes: () => NodeMap) {}

  /** Lists a layer just created, or whose type just changed, when it is a component. */
  changed(node: SceneNode): void {
    if (this.indexed && isComponent(node)) this.ids.add(node.id)
  }

  /** Reads the layers again when next asked, for callers that write into the node map. */
  invalidate(): void {
    this.indexed = null
  }

  components(): SceneNode[] {
    const nodes = this.current()
    return [...this.ids].flatMap((id) => {
      const node = nodes.get(id)
      return node && isComponent(node) ? [node] : []
    })
  }

  private current(): NodeMap {
    const nodes = this.nodes()
    if (this.indexed !== nodes) {
      this.ids.clear()
      for (const node of nodes.values()) if (isComponent(node)) this.ids.add(node.id)
      this.indexed = nodes
    }
    return nodes
  }
}
