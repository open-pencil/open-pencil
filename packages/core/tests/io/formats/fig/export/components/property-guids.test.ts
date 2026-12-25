import { beforeAll, expect, test } from 'bun:test'

import { cardPropertyGuids, wideCard } from '#core-tests/helpers/fig/component-sets'
import { savedFigRecords } from '#core-tests/helpers/fig/saved-records'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'

beforeAll(async () => {
  await initCodec()
})

/** A property GUID past 31 bits in the session the counter mints canvases and properties in. */
const WIDE = '0:2147483648'

async function saved(graph: SceneGraph) {
  return cardPropertyGuids(await savedFigRecords(graph))
}

// The counter starts past every GUID within 31 bits, here at the GUID the wide property keeps,
// so it steps over that GUID rather than hand it to the new property or the internal canvas.
test.each([
  ['the new property', false],
  ['the internal canvas', true]
])(
  'nothing a full save mints, such as %s, takes the GUID past 31 bits a property keeps',
  async (_, variables) => {
    const { definitions, assignments, records } = await saved(
      wideCard('0:2147483647', WIDE, { variables })
    )
    expect(definitions[0]).toBe(WIDE)
    expect(new Set(definitions).size).toBe(2)
    expect(assignments).toEqual(definitions)
    for (const property of definitions) expect(records).not.toContain(property)
  }
)

// A property GUID past 31 bits does not move the counter, which mints layers' GUIDs too.
test('a full save beside a property GUID past 31 bits mints GUIDs within 31 bits', async () => {
  const { definitions, records } = await saved(wideCard('0:7', WIDE))
  expect(definitions[0]).toBe(WIDE)
  for (const guid of [...records, definitions[1]])
    expect(Number(guid?.split(':')[1])).toBeLessThanOrEqual(0x7fffffff)
})
