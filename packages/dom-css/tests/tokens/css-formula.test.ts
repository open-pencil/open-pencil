import { expect, test } from 'bun:test'

import { cssFormulaSource } from '#dom-css/tokens/formula'

import { SceneGraph, type TokenUnit, type Variable } from '@open-pencil/scene-graph'

const graph = new SceneGraph()
const collection = graph.createCollection('Tokens')
const token = (name: string, unit: TokenUnit, id: string): Variable =>
  Object.assign(graph.createVariable(name, 'FLOAT', collection.id, 4), { id, unit })
const tokens: Record<string, Variable> = {
  base: token('base', 'px', 'v1'),
  'space-lg': token('space-lg', 'rem', 'v2'),
  count: token('count', 'none', 'v3'),
  slow: token('slow', 's', 'v4')
}
const formula = (css: string, unit: TokenUnit = 'px') =>
  cssFormulaSource(css, unit, (name) => tokens[name])

test('arithmetic over tokens and lengths becomes a formula in stored pixels', () => {
  expect(formula('calc(var(--base) * 2 + 4px)')).toBe('({#v1} * 2 + 4)')
  expect(formula('calc((var(--base) + 1rem) / 2)')).toBe('(({#v1} + 16) / 2)')
  expect(formula('var(--space-lg)')).toBe('{#v2}')
  expect(formula('12px')).toBe('12')
  expect(formula('calc(var(--base) - -2px)', 'rem')).toBe('({#v1} - -2)')
})

test('numbers in another unit than the token keep the CSS', () => {
  expect(formula('calc(var(--count) * 2)', 'none')).toBe('({#v3} * 2)')
  expect(formula('4px', 'none')).toBeUndefined()
  expect(formula('calc(100ms + var(--count))', 'ms')).toBe('(100 + {#v3})')
  expect(formula('0.1s', 'ms')).toBeUndefined()
})

test('a token stored in another unit keeps the CSS, as a formula adds stored numbers as they are', () => {
  expect(formula('calc(var(--slow) * 2)', 'ms')).toBeUndefined()
  expect(formula('calc(var(--base) * 2)', 'ms')).toBeUndefined()
  expect(formula('calc(var(--slow) * 2)', 's')).toBe('({#v4} * 2)')
  expect(formula('calc(var(--space-lg) + 4px)', 'px')).toBe('({#v2} + 4)')
})

test('values that depend on where they are used, or unknown tokens, have no formula', () => {
  for (const css of [
    'clamp(1rem, 4vw, 1.5rem)',
    'calc(100% - 24px)',
    '50vw',
    'min(var(--base), 8px)',
    'calc(var(--missing) * 2)',
    'var(--base, 4px)',
    'calc(var(--base) * 2',
    `${'calc('.repeat(100)}1px${')'.repeat(100)}`,
    `calc(${'1px + '.repeat(1000)}1px)`,
    '12px\u00a0',
    ''
  ])
    expect(formula(css)).toBeUndefined()
})
