import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

export function materializeComponentReferences(message: { nodeChanges: NodeChange[] }): {
  changedValues: number
}
export function materializeComponentValues(message: { nodeChanges: NodeChange[] }): {
  changedValues: number
}
