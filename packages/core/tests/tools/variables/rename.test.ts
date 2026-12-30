import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { formatVariableFormula } from '@open-pencil/scene-graph/variables'

import { renameVariable, setVariable } from '#core/tools/variables/values'

describe('renaming a variable keeps what uses it working', () => {
  test('a layer bound to a renamed variable still resolves to it', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Colors')
    const brand = graph.createVariable('Brand', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    const figma = new FigmaAPI(graph)
    const rect = figma.createRectangle()
    graph.bindVariable(rect.id, 'fills/0/color', brand.id)

    await renameVariable.execute(figma, { id: brand.id, name: 'Accent' })

    expect(graph.getNode(rect.id)?.boundVariables['fills/0/color']).toBe(brand.id)
    expect(graph.resolveColorVariableForNode(rect.id, brand.id)).toEqual({
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
  })

  test('a formula that references a renamed variable still evaluates and prints the new name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Spacing')
    const base = graph.createVariable('base', 'FLOAT', collection.id, 4)
    const gap = graph.createVariable('gap', 'FLOAT', collection.id, 8)
    const mode = collection.defaultModeId
    const figma = new FigmaAPI(graph)
    setVariable.execute(figma, { id: gap.id, mode, formula: '{base} * 3' })

    await renameVariable.execute(figma, { id: base.id, name: 'space/base' })

    const value = graph.variables.get(gap.id)?.valuesByMode[mode]
    expect(value).toBeDefined()
    if (!value) throw new Error('Expected a value')
    expect(formatVariableFormula(graph, value)).toBe('{space/base} * 3')
    expect(graph.resolveVariable(gap.id, mode)).toBe(12)
  })

  test('a stored CSS expression keeps the name it was written with', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Spacing')
    const base = graph.createVariable('base', 'FLOAT', collection.id, 4)
    const gap = graph.createVariable('gap', 'FLOAT', collection.id, 8)
    const mode = collection.defaultModeId
    const figma = new FigmaAPI(graph)
    setVariable.execute(figma, { id: gap.id, mode, css: 'max(var(--base), 4vw)' })
    const before = graph.variables.get(gap.id)?.expressions?.[mode]

    await renameVariable.execute(figma, { id: base.id, name: 'space/base' })

    // CSS written as text is not rewritten on rename.
    expect(graph.variables.get(gap.id)?.expressions?.[mode]).toEqual(before)
    expect(before?.css).toContain('var(--base)')
  })
})
