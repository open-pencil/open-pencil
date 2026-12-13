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

function reimport(files: Array<{ path: string; content: unknown }>, skip: number[] = []) {
  const target = new SceneGraph()
  const bundle = readDesignTokens(
    files.map((entry) => ({ path: entry.path, text: JSON.stringify(entry.content) }))
  )
  const options = defaultTokenImportOptions(target, bundle)
  for (const index of skip) options.collections[index].target = { kind: 'skip' }
  const plan = planTokenImport(target, bundle, options)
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

  test.each([
    ['number', 8, '0', 0],
    ['boolean', true, 'false', false],
    ['string', 'Inter', '""', '']
  ])(
    'a %s formula of %p replaces the value the token holds, though its result is falsy',
    (type, saved, formula, expected) => {
      const named = reimport([
        {
          path: 'Tokens.tokens.json',
          content: {
            token: { $type: type, $value: saved, $extensions: { 'dev.openpencil': { formula } } }
          }
        }
      ])
      const { target, variable, mode } = named('token')
      expect(target.resolveVariable(variable.id, mode)).toBe(expected)
    }
  )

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

  test('a word operator keeps the space that separates it from its operand', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Flags')
    const mode = collection.defaultModeId
    graph.createVariable('on', 'BOOLEAN', collection.id, true)
    const off = graph.createVariable('off', 'BOOLEAN', collection.id, false)
    off.valuesByMode[mode] = parseVariableFormula(graph, off.id, mode, '{on} and not {on}').value
    const { target, variable, mode: read } = reimport(exportDesignTokens(graph).files)('off')
    expect(formatVariableFormula(target, variable.valuesByMode[read])).toBe('{on} and not {on}')
  })

  test('a formula checks against every saved value, whatever order the tokens come in', () => {
    const named = reimport([
      {
        path: 'Spacing.tokens.json',
        content: {
          half: {
            $type: 'number',
            $value: 4,
            $extensions: { 'dev.openpencil': { formula: '8 / {two}' } }
          },
          two: { $type: 'number', $value: 2 }
        }
      }
    ])
    const { target, variable, mode } = named('half')
    expect(formatVariableFormula(target, variable.valuesByMode[mode])).toBe('8 / {two}')
  })

  test('a formula and CSS written for CSS alone both read back', () => {
    const { graph, large } = spacing()
    const mode = graph.variableCollections.get(large.collectionId)?.defaultModeId ?? ''
    large.expressions = { [mode]: { css: 'clamp(1rem, 4vw, 1.5rem)', resolved: 18 } }
    const { target, variable, mode: read } = reimport(exportDesignTokens(graph).files)('large')
    expect(formatVariableFormula(target, variable.valuesByMode[read])).toBe('{base} * 4 + 2')
    expect(variable.expressions?.[read]?.css).toBe('clamp(1rem, 4vw, 1.5rem)')
  })

  test('CSS is read in the unit its token declares', () => {
    const named = reimport([
      {
        path: 'Motion.tokens.json',
        content: {
          base: { $type: 'number', $value: 100, $extensions: { 'dev.openpencil': { unit: 'ms' } } },
          slow: {
            $type: 'number',
            $value: 250,
            $extensions: {
              'dev.openpencil': { unit: 'ms', expression: 'calc(var(--base) * 2 + 50ms)' }
            }
          }
        }
      }
    ])
    const { target, variable, mode } = named('slow')
    expect(formatVariableFormula(target, variable.valuesByMode[mode])).toBe('{base} * 2 + 50')
  })

  test('CSS that becomes a formula replaces the expression the mode held', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Spacing')
    const mode = collection.defaultModeId
    graph.createVariable('base', 'FLOAT', collection.id, 4)
    const wide = graph.createVariable('wide', 'FLOAT', collection.id, 8)
    wide.expressions = { [mode]: { css: '50vw', resolved: 8 } }
    const [file] = exportDesignTokens(graph).files
    const text = JSON.stringify(file.content).replace('50vw', 'calc(var(--base) * 2)')
    const bundle = readDesignTokens([{ path: file.path, text }])
    const plan = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))
    importTokensIntoGraph(graph, graph.getPages()[0].id, plan)
    expect(formatVariableFormula(graph, wide.valuesByMode[mode])).toBe('{base} * 2')
    expect(wide.expressions).toBeUndefined()
  })

  test.each([
    ['A', 'B'],
    ['Tokens', 'Tokens']
  ])(
    'a reference to a token of the same name in another collection keeps it, from %p to %p',
    (localName, remoteName) => {
      const graph = new SceneGraph()
      const local = graph.createCollection(localName)
      const remote = graph.createCollection(remoteName)
      graph.createVariable('base', 'FLOAT', local.id, 4)
      const far = graph.createVariable('base', 'FLOAT', remote.id, 10)
      const double = graph.createVariable('double', 'FLOAT', local.id, 0)
      const mode = local.defaultModeId
      double.valuesByMode[mode] = parseVariableFormula(
        graph,
        double.id,
        mode,
        `{#${far.id}} * 2`
      ).value
      const { target, variable, mode: read } = reimport(exportDesignTokens(graph).files)('double')
      expect(target.resolveVariable(variable.id, read)).toBe(20)
    }
  )

  test.each([false, true])(
    'a reference to a collection left out stays out, though another shares its name, it first: %p',
    (remoteFirst) => {
      const graph = new SceneGraph()
      const first = graph.createCollection('Tokens')
      const second = graph.createCollection('Tokens')
      const [local, remote] = remoteFirst ? [second, first] : [first, second]
      graph.createVariable('base', 'FLOAT', local.id, 4)
      const far = graph.createVariable('base', 'FLOAT', remote.id, 10)
      const double = graph.createVariable('double', 'FLOAT', local.id, 0)
      const mode = local.defaultModeId
      double.valuesByMode[mode] = parseVariableFormula(
        graph,
        double.id,
        mode,
        `{#${far.id}} * 2`
      ).value
      const files = exportDesignTokens(graph).files
      const { target, variable, mode: read } = reimport(files, [remoteFirst ? 0 : 1])('double')
      expect(target.resolveVariable(variable.id, read)).toBe(20)
    }
  )

  test('a resolver name finds its collection in the resolver file that read the reference', () => {
    const set = (collection: string, base: number, extra: Record<string, unknown> = {}) => ({
      path: `${collection}/Mode 1.tokens.json`,
      content: {
        base: { $type: 'number', $value: base },
        ...extra,
        $extensions: { 'dev.openpencil': { collection, mode: 'Mode 1', default: true } }
      }
    })
    const resolver = (folder: string, collection: string) => ({
      path: `${folder}/tokens.resolver.json`,
      content: {
        version: '2025-11-01',
        sets: { Shared: { sources: [{ $ref: `../${collection}/Mode 1.tokens.json` }] } },
        resolutionOrder: [{ $ref: '#/sets/Shared' }]
      }
    })
    const double = {
      $type: 'number',
      $value: 20,
      $extensions: {
        'dev.openpencil': {
          formula: '{base} * 2',
          formulaTargets: [{ collection: 'Beta', name: 'base', resolverName: 'Shared' }]
        }
      }
    }
    const named = reimport([
      set('Alpha', 4),
      set('Beta', 10, { double }),
      resolver('alpha', 'Alpha'),
      resolver('beta', 'Beta')
    ])
    const { target, variable, mode } = named('double')
    expect(target.variableCollections.get(variable.collectionId)?.name).toBe('Beta')
    expect(target.resolveVariable(variable.id, mode)).toBe(20)
  })

  test('a formula of long token names reads back when its IDs fit', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Spacing')
    const mode = collection.defaultModeId
    const long = graph.createVariable('a'.repeat(240), 'FLOAT', collection.id, 1)
    const sum = graph.createVariable('sum', 'FLOAT', collection.id, 0)
    const source = Array.from({ length: 20 }, () => `{#${long.id}}`).join(' + ')
    sum.valuesByMode[mode] = parseVariableFormula(graph, sum.id, mode, source).value
    const { target, variable, mode: read } = reimport(exportDesignTokens(graph).files)('sum')
    expect(target.resolveVariable(variable.id, read)).toBe(20)
    expect(typeof variable.valuesByMode[read]).toBe('object')
  })
})
