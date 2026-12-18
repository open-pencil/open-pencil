import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { layoutSizing } from '@open-pencil/scene-graph/layout'
import { parseVariableFormula } from '@open-pencil/scene-graph/variables'

import { bindVariable } from '#core/tools/variables/bindings'
import { getVariable, listVariables } from '#core/tools/variables/read'
import { createVariable } from '#core/tools/variables/values'

async function setup() {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Tokens')
  const figma = new FigmaAPI(graph)
  const rect = figma.createRectangle()
  const variable = (await createVariable.execute(figma, {
    name: 'radius/card',
    type: 'FLOAT',
    collection_id: collection.id,
    value: '8'
  })) as { id: string }
  return { graph, figma, rect, variable }
}

describe('bind_variable', () => {
  test('a null variable unbinds the field', async () => {
    const { graph, figma, rect, variable } = await setup()
    const field = 'cornerRadius'
    await bindVariable.execute(figma, { node_id: rect.id, field, variable_id: variable.id })
    expect(graph.getNode(rect.id)?.boundVariables[field]).toBeDefined()

    expect(
      await bindVariable.execute(figma, { node_id: rect.id, field, variable_id: null })
    ).toEqual({ unbound: true, node_id: rect.id, field })
    expect(graph.getNode(rect.id)?.boundVariables[field]).toBeUndefined()
    expect(
      await bindVariable.execute(figma, { node_id: rect.id, field, variable_id: null })
    ).toEqual({ error: `No binding found for field "${field}" on node "${rect.id}"` })
  })
})

describe('bind_variable on a size', () => {
  test('a hugging height becomes fixed at the bound value', async () => {
    const { graph, figma, variable } = await setup()
    const stack = figma.createFrame()
    stack.layoutMode = 'VERTICAL'
    stack.layoutSizingVertical = 'HUG'

    await bindVariable.execute(figma, {
      node_id: stack.id,
      field: 'height',
      variable_id: variable.id
    })

    const bound = graph.getNode(stack.id)
    expect(bound && layoutSizing(graph, bound, 'VERTICAL')).toBe('FIXED')
    expect(bound?.height).toBe(8)
  })
})

describe('bind_variable on a corner or a stroke side', () => {
  test('draws the corners apart, the others keeping the radius', async () => {
    const { graph, figma, rect, variable } = await setup()
    rect.cornerRadius = 4
    const field = 'topLeftRadius'
    await bindVariable.execute(figma, { node_id: rect.id, field, variable_id: variable.id })
    expect(graph.getNode(rect.id)).toMatchObject({
      independentCorners: true,
      topLeftRadius: 8,
      topRightRadius: 4,
      bottomLeftRadius: 4
    })
  })

  test('draws the stroke sides apart, the others keeping the weight', async () => {
    const { graph, figma, rect, variable } = await setup()
    rect.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
    rect.strokeWeight = 2
    const field = 'borderTopWeight'
    await bindVariable.execute(figma, { node_id: rect.id, field, variable_id: variable.id })
    expect(graph.getNode(rect.id)).toMatchObject({
      independentStrokeWeights: true,
      borderTopWeight: 8,
      borderRightWeight: 2,
      borderLeftWeight: 2
    })
  })
})

describe('list_variables', () => {
  test('a query keeps the variables whose names contain it, in any case', async () => {
    const { figma } = await setup()
    expect(await listVariables.execute(figma, { query: 'CARD' })).toMatchObject({
      count: 1,
      variables: [{ name: 'radius/card' }]
    })
    expect(await listVariables.execute(figma, { query: 'button' })).toEqual({
      count: 0,
      collections: [],
      variables: []
    })
  })

  test('leaves out a deleted variable the file keeps for its bindings', async () => {
    const { graph, figma, variable } = await setup()
    const record = graph.variables.get(variable.id)
    if (!record) throw new Error('Expected the variable in the graph')
    Object.assign(record, { deleted: true })

    expect(await listVariables.execute(figma, {})).toEqual({
      count: 0,
      collections: [],
      variables: []
    })
  })

  test('a collection filter keeps its variables and reports the collection with its modes', async () => {
    const { graph, figma } = await setup()
    const theme = graph.createCollection('Theme')
    graph.renameMode(theme.id, theme.defaultModeId, 'Light')
    graph.createVariable('Primary', 'COLOR', theme.id, { r: 1, g: 0, b: 0, a: 1 })

    expect(await listVariables.execute(figma, { collection: 'theme' })).toMatchObject({
      count: 1,
      collections: [{ id: theme.id, name: 'Theme', modes: ['Light'] }],
      variables: [{ name: 'Primary', value: '#ff0000' }]
    })
  })

  test('lists a formula as written, with what it gives', async () => {
    const { graph, figma } = await setup()
    const collection = graph.createCollection('Spacing')
    graph.createVariable('Gap', 'FLOAT', collection.id, 8)
    const large = graph.createVariable('Large', 'FLOAT', collection.id, 0)
    large.valuesByMode[collection.defaultModeId] = parseVariableFormula(
      graph,
      large.id,
      collection.defaultModeId,
      '({Gap} * 2)'
    ).value

    expect(await listVariables.execute(figma, { query: 'large' })).toMatchObject({
      variables: [{ value: '{Gap} * 2 = 16' }]
    })
  })

  test('lists a timing in milliseconds and an easing by name', async () => {
    const { graph, figma } = await setup()
    const collection = graph.createCollection('Motion')
    graph.createVariable('Fast', 'TIMING', collection.id, 0.15)
    graph.createVariable('Out', 'EASING', collection.id, { easing: 'OUT_CUBIC' })

    expect(await listVariables.execute(figma, { collection: 'motion' })).toMatchObject({
      variables: [
        { name: 'Fast', value: '150ms' },
        { name: 'Out', value: 'Ease out' }
      ]
    })
  })
})

describe('library variables in the tools', () => {
  test('list and get report a library copy, not hidden from publishing', async () => {
    const { graph, figma } = await setup()
    const library = graph.createCollection('Library')
    Object.assign(library, { key: 'library-collection', version: '1:1' })
    const shared = graph.createVariable('shared/gap', 'FLOAT', library.id, 4)
    Object.assign(shared, { key: 'library-gap', version: '1:1', hiddenFromPublishing: true })

    expect(await listVariables.execute(figma, { query: 'gap' })).toMatchObject({
      count: 1,
      variables: [{ id: shared.id, hiddenFromPublishing: false }]
    })
    expect(await getVariable.execute(figma, { id: shared.id })).toMatchObject({
      id: shared.id,
      hiddenFromPublishing: false
    })
  })
})
