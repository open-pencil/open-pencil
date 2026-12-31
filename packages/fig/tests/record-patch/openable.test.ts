import { expect, test } from 'bun:test'

import { MAX_LAYER_DEPTH } from '#fig/instance-overrides/types'
import { patchFigMessage } from '#fig/record-patch/index'
import { assertOpenableRecords } from '#fig/record-patch/openable'

import { figmaSchema } from '@open-pencil/kiwi/fig'
import {
  createNodeChangesMessage,
  encodeMessage,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'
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

test('a variable put back in its old place counts at the depth it is written at', async () => {
  await initCodec()
  const frames = nested(MAX_LAYER_DEPTH - 2)
  const under = (parent: number) => ({ guid: guid(parent), position: '!' })
  const collection: NodeChange = { guid: guid(900), type: 'VARIABLE_SET' }
  const variable: NodeChange = { guid: guid(901), type: 'VARIABLE', parentIndex: under(900) }
  const archive = encodeMessage(
    createNodeChangesMessage(0, 0, [
      ...frames,
      { ...collection, parentIndex: under(frames.length) },
      variable
    ])
  )
  const save = (moved: boolean) => () =>
    patchFigMessage(figmaSchema, archive, {
      records: [
        ...(moved ? [{ guid: guid(902), type: 'FRAME', parentIndex: under(1) }] : []),
        { ...collection, parentIndex: under(1) },
        variable
      ],
      fields: moved ? [{ guid: guid(2), set: { parentIndex: under(902) }, unset: [] }] : [],
      blobs: [],
      removed: [],
      replaceVariables: true
    })
  expect(save(false)).not.toThrow()
  expect(save(true)).toThrow('The saved file would not open again')
})
