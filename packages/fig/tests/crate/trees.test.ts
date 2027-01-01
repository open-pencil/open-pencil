import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'

import {
  combinedSet,
  combinedSetWithDirectBinding,
  componentWithOwnDefaults
} from '#fig-tests/helpers/combined-set'
import { componentPropDefsOf } from '#fig-tests/helpers/component-props'
import {
  expectSameTrees,
  instanceOf,
  INTERNAL_PAGE,
  layersOf,
  PAGE,
  record
} from '#fig-tests/helpers/scene-graph-crate/documents'
import { omit } from 'es-toolkit'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { readFixtureBytes } from '@open-pencil/test-support/paths'

/** The ids both readers give the layers of a document with these records on its page. */
const idsOf = async (records: NodeChange[]) => (await layersOf(records)).map(({ id }) => id)

const contentDigest = (content: string) => createHash('sha256').update(content).digest('hex')

const FIXTURES = [
  'circle-text.fig',
  'gold-preview.fig',
  'slots.fig',
  'variable-override-precedence.fig'
]

test.each(FIXTURES)(
  'the scene graph crate opens %s as the same tree of layers as the reader',
  async (fixture) => {
    await expectSameTrees(readFixtureBytes(fixture))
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

test('a component saved twice, on the page and then in its frame, opens in the frame', async () => {
  const layers = await layersOf([
    record(4, 'SYMBOL'),
    record(5, 'TEXT', { textData: { characters: 'Go' } }, guid(4)),
    record(3, 'FRAME'),
    record(4, 'SYMBOL', {}, guid(3)),
    record(5, 'TEXT', { textData: { characters: 'Go' } }, guid(4)),
    record(6, 'INSTANCE', instanceOf(4))
  ])
  expect(layers.map(({ id }) => id)).toContain('I1:6;1:5')
  expect(layers.filter(({ id }) => id === '1:4' || id === '1:5')).toEqual([
    expect.objectContaining({ id: '1:4', parentId: '1:3' }),
    expect.objectContaining({ id: '1:5', parentId: '1:4' })
  ])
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

test('a variant’s layers note where they differ from the set’s defaults, and their copies do not', async () => {
  const layers = await layersOf(combinedSet())
  const references = (id: string) => layers.find((layer) => layer.id === id)
  expect(['1:42', '1:52', '1:53', 'I1:70;1:52'].map(references)).toMatchObject([
    { componentPropertyReferences: [{ propertyId: '1:60', field: 'TEXT' }] },
    {
      componentPropertyReferences: [
        {
          propertyId: '1:60',
          field: 'TEXT',
          ownContent: { componentId: '1:51', digest: contentDigest('Fancy') }
        }
      ]
    },
    {
      componentPropertyReferences: [
        {
          propertyId: '1:61',
          field: 'VISIBLE',
          ownContent: { componentId: '1:51', digest: contentDigest('true') }
        }
      ]
    },
    { componentPropertyReferences: [{ propertyId: '1:60', field: 'TEXT' }] }
  ])
  expect(references('I1:70;1:52')?.componentPropertyReferences).toEqual([
    { propertyId: '1:60', field: 'TEXT' }
  ])
})

test('a variant’s layer notes what it binds through a copy, not what names the set’s property', async () => {
  const layers = await layersOf(combinedSetWithDirectBinding())
  expect(layers.find(({ id }) => id === '1:52')?.componentPropertyReferences).toEqual([
    { propertyId: '1:60', field: 'TEXT' },
    {
      propertyId: '1:61',
      field: 'VISIBLE',
      ownContent: { componentId: '1:51', digest: contentDigest('true') }
    }
  ])
})

test('a variant’s layer that shows a set’s default saved as variable data notes nothing', async () => {
  const typedDefault = { varValue: { value: { textValue: 'Plain' } } }
  const layers = await layersOf(
    combinedSet().map((saved) => ({
      ...saved,
      ...(saved.isStateGroup && {
        componentPropDefs: componentPropDefsOf(saved)?.map((definition) =>
          definition.id?.localID === 60
            ? { ...omit(definition, ['initialValue']), ...typedDefault }
            : definition
        )
      })
    }))
  )
  const labels = ['1:42', '1:52'].map((id) => layers.find((layer) => layer.id === id))
  expect(labels.map((label) => label?.componentPropertyReferences)).toEqual([
    [{ propertyId: '1:60', field: 'TEXT' }],
    [
      {
        propertyId: '1:60',
        field: 'TEXT',
        ownContent: { componentId: '1:51', digest: contentDigest('Fancy') }
      }
    ]
  ])
})

test('a component outside a set shows the icon its own property defaults to', async () => {
  expect(await idsOf(componentWithOwnDefaults())).toEqual(
    expect.arrayContaining(['I1:9;1:8', 'I1:5;1:9;1:8'])
  )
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
