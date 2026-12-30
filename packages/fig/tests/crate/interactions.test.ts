import { test } from 'bun:test'

import { expectSameFields, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { parseFigBuffer } from '#fig/archive/index'
import { symbolDataOf } from '#fig/instance-overrides/types'

import type { GUID } from '@open-pencil/kiwi/fig'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'

const id = (localID: number): GUID => ({ sessionID: 5, localID })
const link = (localID: number, target: number) => ({
  id: id(localID),
  event: { interactionType: 'ON_CLICK' },
  actions: [{ connectionType: 'INTERNAL_NODE', transitionNodeID: id(target) }]
})
const retarget = (localID: number) => ({
  id: id(localID),
  event: {},
  actions: [{ transitionNodeID: id(90) }],
  isDeleted: false
})

test('both readers merge what an instance claims of its interactions by id', async () => {
  const records = parseFigBuffer(readFixtureArrayBuffer('gold-preview.fig')).nodeChanges
  const instance = records.find((record) => record.type === 'INSTANCE' && symbolDataOf(record))
  const data = instance && symbolDataOf(instance)
  const componentId = data?.symbolID
  const component =
    componentId &&
    records.find(({ guid }) => guid && guidToString(guid) === guidToString(componentId))
  if (!component) throw new Error('gold-preview.fig places no instance')
  component.prototypeInteractions = [link(1, 80), link(2, 80), link(3, 80)]
  data.symbolOverrides = [
    ...(data.symbolOverrides ?? []),
    {
      guidPath: { guids: [componentId] },
      // Changed, replaced, added, one the component lacks changed, and removed.
      prototypeInteractions: [
        retarget(1),
        link(2, 91),
        link(4, 92),
        retarget(7),
        { id: id(3), isDeleted: true }
      ]
    }
  ]
  expectSameFields(await readFieldsWithBoth(new Uint8Array(await figArchiveOf(records))))
})
