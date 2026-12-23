import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  readerTrees,
  readTreesWithCrate,
  treeDifferences
} from '#fig-tests/helpers/scene-graph-crate/trees'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

/** Compares the two readers' trees of a file, and gives the layer ids both read. */
async function expectCrateBuildsTheReadersTree(file: Uint8Array): Promise<string[]> {
  const reader = readerTrees(file)
  const { compared, differences } = treeDifferences(reader, await readTreesWithCrate(file))
  expect(differences.slice(0, 20)).toEqual([])
  expect(compared).toBeGreaterThan(0)
  return reader.all.map(({ id }) => id)
}

const PAGE = guid(1)
const INTERNAL_PAGE = guid(2)

/** A record under `parent`, a page's by default. */
const record = (
  id: number,
  type: string,
  fields: Partial<NodeChange> = {},
  parent = PAGE,
  position = String.fromCharCode(64 + id)
): NodeChange => ({ guid: guid(id), type, parentIndex: { guid: parent, position }, ...fields })

const instanceOf = (component: number): Partial<NodeChange> => ({
  symbolData: { symbolID: guid(component) }
})

/** The ids both readers give the layers of a document with these records on its page. */
async function idsOf(records: NodeChange[]): Promise<string[]> {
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
  return expectCrateBuildsTheReadersTree(new Uint8Array(file))
}

const FIXTURES = [
  'circle-text.fig',
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig'
]

test.each(FIXTURES)(
  'the scene graph crate opens %s as the same tree of layers as the reader',
  async (fixture) => {
    await expectCrateBuildsTheReadersTree(readFixtureBytes(fixture))
  }
)

test('an instance placed from another instance shows the component at the end of the chain', async () => {
  const ids = await idsOf([
    record(3, 'SYMBOL'),
    record(4, 'TEXT', {}, guid(3)),
    record(5, 'INSTANCE', instanceOf(3)),
    record(6, 'INSTANCE', instanceOf(5))
  ])
  expect(ids).toContain('I1:6;1:4')
})

test('a component defined inside another is a copy in an instance of the outer one', async () => {
  const ids = await idsOf([
    record(3, 'SYMBOL'),
    record(4, 'SYMBOL', {}, guid(3)),
    record(5, 'INSTANCE', instanceOf(6), guid(4)),
    record(6, 'SYMBOL'),
    record(7, 'TEXT', {}, guid(6)),
    record(8, 'INSTANCE', instanceOf(3))
  ])
  expect(ids).toEqual(expect.arrayContaining(['1:4', 'I1:8;1:4', 'I1:8;1:5', 'I1:8;1:5;1:7']))
})

test('slot content two instances share keeps its GUID in the first and takes a counter id in the second', async () => {
  const slot = guid(20)
  const filled: Partial<NodeChange> = {
    ...instanceOf(3),
    componentPropAssignments: [
      { defID: slot, varValue: { value: { slotContentIdValue: { guid: guid(10) } } } }
    ]
  }
  const ids = await idsOf([
    record(3, 'SYMBOL', { componentPropDefs: [{ id: slot, name: 'Content', type: 'SLOT' }] }),
    record(
      4,
      'FRAME',
      {
        parameterConsumptionMap: {
          entries: [
            {
              variableField: 'SLOT_CONTENT_ID',
              variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: slot } } }
            }
          ]
        }
      },
      guid(3)
    ),
    record(5, 'INSTANCE', filled),
    record(6, 'INSTANCE', filled),
    record(7, 'SYMBOL'),
    record(8, 'TEXT', {}, guid(7)),
    record(10, 'FRAME', { isSlotContent: true }, INTERNAL_PAGE),
    record(11, 'TEXT', {}, guid(10)),
    record(12, 'INSTANCE', instanceOf(7), guid(10))
  ])
  expect(ids).toEqual(expect.arrayContaining(['1:11', '1:12', 'I1:12;1:8']))
  expect(ids.filter((id) => /^0:\d+$/.test(id))).toHaveLength(2)
  expect(ids.filter((id) => /^I0:\d+;1:8$/.test(id))).toHaveLength(1)
})

test('FigJam objects are read with the layers they are drawn with', async () => {
  const ids = await idsOf([
    record(3, 'STICKY'),
    record(4, 'SHAPE_WITH_TEXT'),
    record(5, 'CONNECTOR'),
    record(6, 'RECTANGLE')
  ])
  expect(ids.filter((id) => id.startsWith('0:'))).toHaveLength(6)
})

test('a layer saved at the same position as a style opened before it goes first', async () => {
  await idsOf([
    record(3, 'RECTANGLE', { styleType: 'FILL' }, PAGE, 'a'),
    record(4, 'RECTANGLE', {}, PAGE, 'a'),
    record(5, 'RECTANGLE', {}, PAGE, 'b'),
    record(6, 'RECTANGLE', { styleType: 'FILL' }, INTERNAL_PAGE, 'a'),
    record(7, 'RECTANGLE', {}, INTERNAL_PAGE, 'a')
  ])
})

test('a layer saved at an empty position goes before those of a style opened first', async () => {
  await idsOf([
    record(3, 'RECTANGLE', { styleType: 'FILL' }, PAGE, 'b'),
    record(4, 'RECTANGLE', {}, PAGE, ''),
    record(5, 'RECTANGLE', {}, PAGE, 'a')
  ])
})

test("a variant brings the component its set's swap property defaults to", async () => {
  const swap = guid(20)
  const ids = await idsOf([
    record(
      3,
      'FRAME',
      {
        isStateGroup: true,
        componentPropDefs: [
          {
            id: swap,
            name: 'Icon',
            type: 'INSTANCE_SWAP',
            initialValue: { guidValue: guid(6) }
          }
        ]
      },
      INTERNAL_PAGE
    ),
    record(4, 'SYMBOL', { componentPropDefs: [{ id: guid(21), parentPropDefId: swap }] }, guid(3)),
    record(5, 'INSTANCE', instanceOf(4)),
    record(6, 'SYMBOL', {}, INTERNAL_PAGE)
  ])
  expect(ids).toContain('1:6')
})

test('FigJam objects in a component, and their copies, are read as the reader reads them', async () => {
  const objects = (component: number) => [
    record(component + 1, 'STICKY', {}, guid(component)),
    record(component + 2, 'CONNECTOR', {}, guid(component))
  ]
  await idsOf([
    record(3, 'SYMBOL'),
    ...objects(3),
    record(6, 'INSTANCE', instanceOf(3)),
    record(7, 'SYMBOL', {}, INTERNAL_PAGE),
    ...objects(7),
    record(10, 'INSTANCE', instanceOf(7))
  ])
})
