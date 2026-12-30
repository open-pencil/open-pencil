import { expect, test } from 'bun:test'

import { MAX_LAYER_DEPTH } from '#fig/instance-overrides/types'
import { assertOpenableRecords } from '#fig/record-patch/openable'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

/** A page holding `depth` frames, each in the one before. */
const nested = (depth: number): NodeChange[] => [
  { guid: guid(1), type: 'CANVAS' },
  ...Array.from({ length: depth }, (_, index): NodeChange => ({
    guid: guid(index + 2),
    type: 'FRAME',
    parentIndex: { guid: guid(index + 1), position: '!' }
  }))
]

test('layers nested as deep as a read follows pass', () => {
  expect(() => assertOpenableRecords(nested(MAX_LAYER_DEPTH))).not.toThrow()
})

test('layers nested deeper are refused', () => {
  expect(() => assertOpenableRecords(nested(MAX_LAYER_DEPTH + 1))).toThrow(
    'The saved file would not open again'
  )
})

test('a removed record does not count, as the reader leaves it out', () => {
  const records = nested(MAX_LAYER_DEPTH + 1)
  const last: NodeChange = { ...records[records.length - 1], phase: 'REMOVED' }
  expect(() => assertOpenableRecords([...records.slice(0, -1), last])).not.toThrow()
})
