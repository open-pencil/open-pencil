import { expect, test } from 'bun:test'

import { sceneNodeToKiwi, FigBlobTable } from '#fig/node-change/index'

import { SceneGraph } from '@open-pencil/scene-graph'

/** The fields a record's parameter map binds, in order. */
function parameterFields(record: { parameterConsumptionMap?: unknown }): string[] {
  const map = record.parameterConsumptionMap as
    | { entries?: Array<{ variableField?: string }> }
    | undefined
  return (map?.entries ?? []).map((entry) => entry.variableField ?? '')
}

test('a slot frame with a bound corner radius keeps its slot reference in the parameter map', () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  graph.addCollection({
    id: 'collection',
    name: 'Theme',
    modes: [{ modeId: 'mode', name: 'Mode' }],
    defaultModeId: 'mode',
    variableIds: []
  })
  graph.addVariable({
    id: 'radius',
    name: 'Radius',
    type: 'FLOAT',
    collectionId: 'collection',
    valuesByMode: { mode: 12 },
    description: '',
    hiddenFromPublishing: false
  })
  const component = graph.createNode('COMPONENT', page.id, {
    name: 'Card',
    componentPropertyDefinitions: [
      { id: 'prop:slot', name: 'Content', type: 'SLOT', defaultValue: '' }
    ]
  })
  graph.createNode('FRAME', component.id, {
    name: 'Content',
    cornerRadius: 12,
    boundVariables: { cornerRadius: 'radius' },
    componentPropertyReferences: [{ propertyId: 'prop:slot', field: 'SLOT_CONTENT' }]
  })

  const records = sceneNodeToKiwi(
    component,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )
  const frame = records.find((record) => record.name === 'Content')
  expect(frame).toBeDefined()
  expect(parameterFields(frame ?? {}).sort()).toEqual(['CORNER_RADIUS', 'SLOT_CONTENT_ID'])
})

test('a layer names the type Figma gives each field a component property binds', () => {
  const graph = new SceneGraph()
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    componentPropertyDefinitions: [
      { id: '80:1', name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' },
      { id: '80:2', name: 'Caption', type: 'TEXT', defaultValue: 'Hello' },
      { id: '80:3', name: 'Symbol', type: 'INSTANCE_SWAP', defaultValue: '' },
      { id: '80:4', name: 'Content', type: 'SLOT', defaultValue: '' }
    ]
  })
  graph.createNode('FRAME', component.id, {
    name: 'Bound',
    componentPropertyReferences: [
      { propertyId: '80:1', field: 'VISIBLE' },
      { propertyId: '80:2', field: 'TEXT' },
      { propertyId: '80:3', field: 'INSTANCE_SWAP' },
      { propertyId: '80:4', field: 'SLOT_CONTENT' }
    ]
  })

  const records = sceneNodeToKiwi(
    component,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )
  const bound = records.find((record) => record.name === 'Bound')
  const entries = bound?.parameterConsumptionMap?.entries ?? []
  expect(
    entries.map(({ variableField, variableData }) => [
      variableField,
      variableData?.dataType,
      variableData?.resolvedDataType
    ])
  ).toEqual([
    ['VISIBLE', 'PROP_REF', 'BOOLEAN'],
    ['TEXT_DATA', 'PROP_REF', 'TEXT_DATA'],
    ['OVERRIDDEN_SYMBOL_ID', 'PROP_REF', 'SYMBOL_ID'],
    ['SLOT_CONTENT_ID', 'PROP_REF', 'SLOT_CONTENT_ID']
  ])
})
