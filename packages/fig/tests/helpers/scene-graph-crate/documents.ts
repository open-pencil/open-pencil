import { expect } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

import { readerTrees, readTreesWithCrate, treeDifferences, type Tree } from './trees'

export const PAGE = guid(1)
export const INTERNAL_PAGE = guid(2)

/** A record under `parent`, a page's by default. */
export const record = (
  id: number,
  type: string,
  fields: Partial<NodeChange> = {},
  parent = PAGE,
  position = String.fromCharCode(64 + id)
): NodeChange => ({ guid: guid(id), type, parentIndex: { guid: parent, position }, ...fields })

export const instanceOf = (component: number): Partial<NodeChange> => ({
  symbolData: { symbolID: guid(component) }
})

/** Compares the two readers' trees of a file, and gives the layers both read. */
export async function expectSameTrees(file: Uint8Array): Promise<Tree> {
  const reader = readerTrees(file)
  const { compared, differences } = treeDifferences(reader, await readTreesWithCrate(file))
  expect(differences.slice(0, 20)).toEqual([])
  expect(compared).toBeGreaterThan(0)
  return reader.all
}

/** The layers both readers give a document with these records on its page. */
export async function layersOf(records: NodeChange[]): Promise<Tree> {
  const document = { sessionID: 0, localID: 0 }
  const file = await figArchiveOf([
    { guid: document, type: 'DOCUMENT' },
    { guid: PAGE, type: 'CANVAS', parentIndex: { guid: document, position: '!' } },
    {
      guid: INTERNAL_PAGE,
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: document, position: '"' }
    },
    ...records
  ])
  return expectSameTrees(new Uint8Array(file))
}
