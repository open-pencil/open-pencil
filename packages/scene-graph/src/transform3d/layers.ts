import type { SceneNode } from '../types'
import { isTilted } from './drawn'

type NodeMap = ReadonlyMap<string, SceneNode>

/**
 * The layers with 3D transforms, so a document without any costs a click or a drag nothing. Built
 * when first asked. A layer stays listed once it had one, so undo and recovery bringing it back
 * need not list it again.
 */
export class TiltedLayerIndex {
  private readonly ids = new Set<string>()
  private indexed: NodeMap | null = null

  constructor(private readonly nodes: () => NodeMap) {}

  /** Lists a layer just created, or whose 3D transform just changed. */
  changed(node: SceneNode): void {
    if (this.indexed && node.transform3d) this.ids.add(node.id)
  }

  /** Whether any layer's 3D transform applies. */
  any(): boolean {
    const nodes = this.nodes()
    if (this.indexed !== nodes) {
      this.ids.clear()
      for (const node of nodes.values()) if (node.transform3d) this.ids.add(node.id)
      this.indexed = nodes
    }
    for (const id of this.ids) {
      const node = nodes.get(id)
      if (node && isTilted(node)) return true
    }
    return false
  }
}
