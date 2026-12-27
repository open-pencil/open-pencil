import type { SceneNode } from '../types'
import { remapStyleRunReferences } from './references'

type NodeMap = ReadonlyMap<string, SceneNode>

function linksLayer(node: SceneNode): boolean {
  return node.styleRuns.some((run) => run.style.hyperlink?.type === 'NODE')
}

/**
 * The texts whose links name layers, so renaming layers need not read every text in the document;
 * a variant switch renames each layer it keeps. Built when first asked. A text stays listed once
 * it linked a layer, so undo and recovery bringing it back need not list it again.
 */
export class TextLinkIndex {
  private readonly ids = new Set<string>()
  private indexed: NodeMap | null = null

  constructor(private readonly nodes: () => NodeMap) {}

  /** Lists a node just created, or whose runs just changed, when it links a layer. */
  changed(node: SceneNode): void {
    if (this.indexed && linksLayer(node)) this.ids.add(node.id)
  }

  /** The texts linking a layer `renames` renames, and their runs once it is renamed. */
  renamed(
    renames: ReadonlyMap<string, string>
  ): Array<{ node: SceneNode; changes: Partial<SceneNode> }> {
    const nodes = this.current()
    return [...this.ids].flatMap((id) => {
      const node = nodes.get(id)
      const follows = node?.styleRuns.some(({ style: { hyperlink } }) => {
        return hyperlink?.type === 'NODE' && renames.has(hyperlink.value)
      })
      if (!node || !follows) return []
      const styleRuns = remapStyleRunReferences(node.styleRuns, {
        variable: (variableId) => variableId,
        style: (styleId) => styleId,
        node: (nodeId) => renames.get(nodeId) ?? nodeId
      })
      return [{ node, changes: { styleRuns } }]
    })
  }

  private current(): NodeMap {
    const nodes = this.nodes()
    if (this.indexed !== nodes) {
      this.ids.clear()
      for (const node of nodes.values()) if (linksLayer(node)) this.ids.add(node.id)
      this.indexed = nodes
    }
    return nodes
  }
}
