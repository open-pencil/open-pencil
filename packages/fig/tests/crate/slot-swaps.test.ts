import { expect, test } from 'bun:test'

import { compareLayers, flatten, LENIENT, openWithCrate } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  swapThroughSlot,
  swapThroughSlots,
  twin
} from '#fig-tests/helpers/instance-overrides/slot-swaps'
import { interpretInstance } from '#fig/instance-overrides/interpret'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const INSTANCE = '1:4'
const REPLACEMENT = '1:5'

/** The layers of the instance that show the replacement, once both readers agree on every field. */
async function swappedInBoth(records: NodeChange[]): Promise<string[]> {
  const read = interpretInstance(records, INSTANCE, LENIENT)
  const crate = await openWithCrate(new Uint8Array(await figArchiveOf(records)))
  const { values, differences } = compareLayers(read, crate, INSTANCE)
  expect(differences).toEqual([])
  expect(values).toBeGreaterThan(0)
  return flatten(read).flatMap(({ layer }) =>
    layer.mainComponentId === REPLACEMENT ? [layer.sourceId] : []
  )
}

/** The records with the one of this id changed. */
const changed = (
  records: NodeChange[],
  localID: number,
  change: (record: NodeChange) => Partial<NodeChange>
): NodeChange[] =>
  records.map((record) =>
    record.guid?.localID === localID ? { ...record, ...change(record) } : record
  )

const frame = (id: number, parent: number): NodeChange => ({
  guid: guid(id),
  type: 'FRAME',
  name: `frame ${id}`,
  parentIndex: { guid: guid(parent), position: '!' }
})

test('a swap reaches the layer the content of a slot holds in both readers', async () => {
  expect(await swappedInBoth(swapThroughSlot([twin(21, 20)]))).toEqual(['1:21'])
  expect(await swappedInBoth(swapThroughSlots([twin(21, 20)]))).toEqual(['1:21'])
  expect(await swappedInBoth(swapThroughSlots([twin(31, 30)]))).toEqual(['1:31'])
})

test('a swap reaches a slot and its layer through the frames around them in both readers', async () => {
  const records = [...swapThroughSlots([frame(22, 20), twin(21, 22)]), frame(8, 1)]
  const inFrame = changed(records, 2, () => ({ parentIndex: { guid: guid(8), position: '!' } }))
  expect(await swappedInBoth(inFrame)).toEqual(['1:21'])
})

test('a swap goes on into the instance the content of a slot holds in both readers', async () => {
  const inner: NodeChange = {
    guid: guid(40),
    type: 'INSTANCE',
    name: 'inner',
    symbolData: { symbolID: guid(41) },
    parentIndex: { guid: guid(6), position: '!' }
  }
  const records = [
    ...swapThroughSlot([twin(21, 20)]),
    { guid: guid(41), type: 'SYMBOL', name: 'inner original' },
    inner
  ]
  const deeper = changed(records, 4, () => ({
    symbolData: {
      symbolID: guid(1),
      symbolOverrides: [{ guidPath: { guids: [guid(7), guid(40)] }, overriddenSymbolID: guid(5) }]
    } as NodeChange['symbolData']
  }))
  expect(await swappedInBoth(deeper)).toEqual(['1:40'])
})

test('a swap whose address the content of two slots holds reaches the first in both readers', async () => {
  expect(await swappedInBoth(swapThroughSlots([twin(21, 20), twin(31, 30)]))).toEqual(['1:21'])
})

test('a swap one slot holds twice, or none holds, changes nothing in both readers', async () => {
  const twice = swapThroughSlot([twin(21, 20, '!'), twin(22, 20, '"')])
  expect(await swappedInBoth(twice)).toEqual([])
  expect(await swappedInBoth(swapThroughSlots([]))).toEqual([])
})

test('a swap in slot content a scaled instance assigned takes its own size in both readers', async () => {
  const hugging = (width: number) =>
    ({ stackMode: 'HORIZONTAL', size: { x: width, y: 10 } }) as const
  let records = swapThroughSlot([{ ...twin(21, 20), ...hugging(30) }])
  records = changed(records, 5, () => hugging(50))
  records = changed(records, 6, () => hugging(30))
  records = changed(records, 4, () => ({
    symbolData: { symbolID: guid(1), uniformScaleFactor: 2 },
    parentIndex: { guid: guid(8), position: '!' }
  }))
  const outer = {
    guid: guid(9),
    type: 'INSTANCE',
    symbolData: {
      symbolID: guid(8),
      symbolOverrides: [{ guidPath: { guids: [guid(4), guid(7)] }, overriddenSymbolID: guid(5) }]
    }
  } as NodeChange
  records = [...records, { guid: guid(8), type: 'SYMBOL', name: 'Row' }, outer]

  const read = interpretInstance(records, '1:9', LENIENT)
  const crate = await openWithCrate(new Uint8Array(await figArchiveOf(records)))
  expect(compareLayers(read, crate, '1:9').differences).toEqual([])
  const swapped = flatten(read).find(({ layer }) => layer.mainComponentId === REPLACEMENT)
  expect(swapped?.layer.properties.size).toEqual({ x: 50, y: 10 })
})
