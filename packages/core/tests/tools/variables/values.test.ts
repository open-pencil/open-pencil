import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import { deleteCollection } from '#core/tools/variables/collections'
import {
  createVariable,
  deleteVariable,
  renameVariable,
  setVariable
} from '#core/tools/variables/values'

function libraryVariable() {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Tokens')
  collection.key = 'library-collection'
  const variable = graph.createVariable('gap', 'FLOAT', collection.id, 8)
  variable.key = 'library-variable'
  return { graph, collection, variable, figma: new FigmaAPI(graph) }
}

describe('variable value tools', () => {
  test('a value the variable cannot hold creates no variable', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Tokens')
    const figma = new FigmaAPI(graph)
    const args = { name: 'gap', type: 'FLOAT' as const, collection_id: collection.id }
    expect(await createVariable.execute(figma, { ...args, value: 'wide' })).toEqual({
      error: '"wide" is not a number'
    })
    expect(graph.variables.size).toBe(0)
    expect(await createVariable.execute(figma, { ...args, value: '8' })).toMatchObject({
      name: 'gap',
      valuesByMode: { [collection.defaultModeId]: 8 }
    })
  })

  test('tools pass on the plugin api refusal for a library variable and change nothing', () => {
    const { graph, collection, variable, figma } = libraryVariable()
    const mode = collection.defaultModeId

    expect(() => setVariable.execute(figma, { id: variable.id, mode, value: '16' })).toThrow(
      'in setValueForMode: Cannot edit a remote variable'
    )
    expect(() => deleteVariable.execute(figma, { id: variable.id })).toThrow(
      'in remove: Cannot edit a remote variable'
    )
    expect(() => deleteCollection.execute(figma, { id: collection.id })).toThrow(
      'in remove: Cannot edit a remote variable collection'
    )
    expect(graph.variables.get(variable.id)?.valuesByMode[mode]).toBe(8)
    expect(graph.variableCollections.has(collection.id)).toBe(true)
  })

  test('timings take CSS times and easings take a preset or a CSS curve', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Motion')
    const figma = new FigmaAPI(graph)
    const mode = collection.defaultModeId
    const create = (name: string, type: 'TIMING' | 'EASING', value: string) =>
      createVariable.execute(figma, { name, type, collection_id: collection.id, value })
    expect(await create('fast', 'TIMING', '250ms')).toMatchObject({
      valuesByMode: { [mode]: 0.25 }
    })
    expect(await create('gentle', 'EASING', 'gentle')).toMatchObject({
      valuesByMode: { [mode]: { easing: 'GENTLE_SPRING' } }
    })
    expect(await create('curve', 'EASING', 'cubic-bezier(0.1, 0.2, 0.3, 0.9)')).toMatchObject({
      valuesByMode: {
        [mode]: { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.9 } }
      }
    })
    expect(await create('slow', 'TIMING', 'slow')).toEqual({
      error: '"slow" is not a time such as 250ms or 0.25s'
    })
    expect(graph.variables.size).toBe(3)
  })

  test('deleting a variable the document lacks reports it', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    expect(await deleteVariable.execute(figma, { id: 'VariableID:9:9' })).toEqual({
      error: 'Variable "VariableID:9:9" not found'
    })
  })

  test('renaming a variable keeps its ID and changes its name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const variable = graph.createVariable('color/primary', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    const figma = new FigmaAPI(graph)
    expect(await renameVariable.execute(figma, { id: variable.id, name: 'color/brand' })).toEqual({
      id: variable.id,
      name: 'color/brand'
    })
    expect(graph.variables.get(variable.id)?.name).toBe('color/brand')
    // The same name on the same variable is not a duplicate.
    expect(await renameVariable.execute(figma, { id: variable.id, name: 'color/brand' })).toEqual({
      id: variable.id,
      name: 'color/brand'
    })
  })

  test('renaming a variable with an unknown ID reports it and changes nothing', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    expect(await renameVariable.execute(figma, { id: 'VariableID:9:9', name: 'x' })).toEqual({
      error: 'Variable "VariableID:9:9" not found'
    })
  })

  test('renaming a variable refuses an invalid or duplicate name and changes nothing', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const first = graph.createVariable('color/primary', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    graph.createVariable('color/secondary', 'COLOR', collection.id, {
      r: 0,
      g: 1,
      b: 0,
      a: 1
    })
    const figma = new FigmaAPI(graph)
    expect(await renameVariable.execute(figma, { id: first.id, name: '' })).toMatchObject({
      error: expect.stringContaining('name cannot be empty')
    })
    expect(await renameVariable.execute(figma, { id: first.id, name: 'a.b' })).toMatchObject({
      error: expect.stringContaining('invalid variable name')
    })
    expect(await renameVariable.execute(figma, { id: first.id, name: 'a{b}' })).toMatchObject({
      error: expect.stringContaining('invalid variable name')
    })
    expect(
      await renameVariable.execute(figma, { id: first.id, name: 'color/secondary' })
    ).toMatchObject({ error: expect.stringContaining('duplicate variable name') })
    expect(graph.variables.get(first.id)?.name).toBe('color/primary')
  })

  test('renaming a library variable is refused and changes nothing', async () => {
    const { graph, variable, figma } = libraryVariable()
    expect(await renameVariable.execute(figma, { id: variable.id, name: 'space' })).toMatchObject({
      error: expect.stringContaining('Cannot edit a remote variable')
    })
    expect(graph.variables.get(variable.id)?.name).toBe('gap')
  })
})

describe('set_variable with a formula or CSS', () => {
  function spacing() {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Spacing')
    const base = graph.createVariable('base', 'FLOAT', collection.id, 4)
    const gap = graph.createVariable('gap', 'FLOAT', collection.id, 8)
    return { graph, base, gap, mode: collection.defaultModeId, figma: new FigmaAPI(graph) }
  }

  test('a formula is stored and evaluated', () => {
    const { graph, gap, mode, figma } = spacing()
    expect(setVariable.execute(figma, { id: gap.id, mode, formula: '{base} * 3' })).toMatchObject({
      value: 12
    })
    expect(graph.resolveVariable(gap.id, mode)).toBe(12)
    expect(setVariable.execute(figma, { id: gap.id, mode, formula: '{nope} * 3' })).toEqual({
      error: 'No variable named nope'
    })
  })

  test('arithmetic CSS becomes a formula; other CSS is kept for export beside the value', () => {
    const { graph, gap, mode, figma } = spacing()
    setVariable.execute(figma, { id: gap.id, mode, css: 'calc(var(--base) * 2 + 0.5rem)' })
    expect(graph.resolveVariable(gap.id, mode)).toBe(16)
    expect(gap.expressions).toBeUndefined()

    setVariable.execute(figma, { id: gap.id, mode, css: 'clamp(1rem, 4vw, 1.5rem)' })
    expect(gap.expressions?.[mode]).toEqual({ css: 'clamp(1rem, 4vw, 1.5rem)' })
    setVariable.execute(figma, { id: gap.id, mode, value: '10' })
    setVariable.execute(figma, { id: gap.id, mode, css: 'clamp(1rem, 4vw, 1.5rem)' })
    expect(gap.expressions?.[mode]).toEqual({ css: 'clamp(1rem, 4vw, 1.5rem)', resolved: 10 })
    setVariable.execute(figma, { id: gap.id, mode, css: '' })
    expect(gap.expressions).toBeUndefined()
  })

  test('CSS that becomes a formula replaces the expression the mode held', () => {
    const { graph, gap, mode, figma } = spacing()
    setVariable.execute(figma, { id: gap.id, mode, css: '50vw' })
    setVariable.execute(figma, { id: gap.id, mode, css: 'calc(var(--base) * 2)' })
    expect(graph.resolveVariable(gap.id, mode)).toBe(8)
    expect(gap.expressions).toBeUndefined()
  })

  test('exactly one of value, formula and css', () => {
    const { gap, mode, figma } = spacing()
    expect(setVariable.execute(figma, { id: gap.id, mode })).toEqual({
      error: 'Give exactly one of value, formula, or css'
    })
    expect(setVariable.execute(figma, { id: gap.id, mode, value: '1', css: '2px' })).toEqual({
      error: 'Give exactly one of value, formula, or css'
    })
  })
})
