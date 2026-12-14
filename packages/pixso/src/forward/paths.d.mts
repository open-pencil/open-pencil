import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

type Guid = NonNullable<NodeChange['guid']>
type PathKind = 'override' | 'cache'
type Counts = Record<PathKind, number>
export interface AddressBook {
  stats?: { owners: number; override: number; cache: number; changed: Counts; unresolved: Counts }
  unresolved?: Array<{ owner: string; kind: PathKind; path: string; at: number; fields: string[] }>
  diagnostics?: Array<{ context: string; owner: string; path: string; reason: string }>
  address(row: { guidPath: { guids: Guid[] } }): Guid[]
}

export function addresses(nodes: readonly NodeChange[]): Required<AddressBook>
