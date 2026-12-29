import { expect, test } from 'bun:test'

import { assertOpenableRecords } from '#fig/record-patch/openable'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const page: NodeChange = { guid: guid(1), type: 'CANVAS', name: 'Page' }
const layer: NodeChange = {
  guid: guid(2),
  type: 'FRAME',
  name: 'Body',
  parentIndex: { guid: guid(1), position: '!' }
}

test('records written once pass', () => {
  expect(() => assertOpenableRecords([page, layer])).not.toThrow()
})

test('a layer written twice is refused by name', () => {
  expect(() => assertOpenableRecords([page, layer, structuredClone(layer)])).toThrow(
    'The saved file would not open again: Duplicate source node 1:2 (Body)'
  )
})

test('a removed record does not count, as the reader leaves it out', () => {
  expect(() => assertOpenableRecords([page, layer, { ...layer, phase: 'REMOVED' }])).not.toThrow()
})
