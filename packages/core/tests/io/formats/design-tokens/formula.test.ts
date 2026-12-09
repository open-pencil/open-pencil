import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { formatVariableFormula, parseVariableFormula } from '@open-pencil/scene-graph/variables'

import {
  defaultTokenImportOptions,
  exportDesignTokens,
  importTokensIntoGraph,
  planTokenImport,
  readDesignTokens
} from '#core/io/formats/design-tokens'

function spacing() {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Spacing')
  const mode = collection.defaultModeId
  const base = graph.createVariable('base', 'FLOAT', collection.id, 4)
  const large = graph.createVariable('large', 'FLOAT', collection.id, 0)
  large.valuesByMode[mode] = parseVariableFormula(graph, large.id, mode, '{base} * 4 + 2').value
  return { graph, base, large }
}

function reimport(files: Array<{ path: string; content: unknown }>) {
  const target = new SceneGraph()
  const bundle = readDesignTokens(
    files.map((entry) => ({ path: entry.path, text: JSON.stringify(entry.content) }))
  )
  const plan = planTokenImport(target, bundle, defaultTokenImportOptions(target, bundle))
  importTokensIntoGraph(target, target.getPages()[0].id, plan)
  const named = (name: string) => {
    const variable = target.getLiveVariables().find((candidate) => candidate.name === name)
    if (!variable) throw new Error(`No ${name}`)
    const collection = target.variableCollections.get(variable.collectionId)
    return { target, variable, mode: collection?.defaultModeId ?? '' }
  }
  return named
}

describe('formulas in token files', () => {
  test('an exported formula reads back as the formula, not only its result', () => {
    const { graph } = spacing()
    const named = reimport(exportDesignTokens(graph).files)
    const { target, variable, mode } = named('large')
    expect(formatVariableFormula(target, variable.valuesByMode[mode])).toBe('{base} * 4 + 2')
    expect(target.resolveVariable(variable.id, mode)).toBe(18)
  })

  test('a formula naming a token the files lack keeps the value the token holds', () => {
    const named = reimport([
      {
        path: 'Spacing.tokens.json',
        content: {
          large: {
            $type: 'dimension',
            $value: { value: 18, unit: 'px' },
            $extensions: { 'dev.openpencil': { formula: '{missing} * 4' } }
          }
        }
      }
    ])
    const { variable, mode } = named('large')
    expect(variable.valuesByMode[mode]).toBe(18)
  })

  test('arithmetic CSS becomes a formula and other CSS stays beside the value', () => {
    const named = reimport([
      {
        path: 'Spacing.tokens.json',
        content: {
          base: { $type: 'dimension', $value: { value: 4, unit: 'px' } },
          double: {
            $type: 'dimension',
            $value: { value: 8, unit: 'px' },
            $extensions: { 'dev.openpencil': { expression: 'calc(var(--base) * 2)' } }
          },
          fluid: {
            $type: 'dimension',
            $value: { value: 20, unit: 'px' },
            $extensions: { 'dev.openpencil': { expression: 'clamp(1rem, 4vw, 1.5rem)' } }
          }
        }
      }
    ])
    const double = named('double')
    expect(formatVariableFormula(double.target, double.variable.valuesByMode[double.mode])).toBe(
      '{base} * 2'
    )
    expect(double.variable.expressions).toBeUndefined()
    const fluid = named('fluid')
    expect(fluid.variable.valuesByMode[fluid.mode]).toBe(20)
    expect(fluid.variable.expressions?.[fluid.mode]).toEqual({
      css: 'clamp(1rem, 4vw, 1.5rem)',
      resolved: 20
    })
  })
})
