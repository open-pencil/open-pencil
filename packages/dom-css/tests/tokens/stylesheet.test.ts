import { describe, expect, test } from 'bun:test'

import dedent from 'dedent'

import { compileTailwindCSS } from '@open-pencil/dom-css'
import { tokenStylesheet } from '@open-pencil/dom-css/export'
import { SceneGraph, type Variable, type VariableValue } from '@open-pencil/scene-graph'

const BLUE_500 = { r: 0.23, g: 0.51, b: 0.96, a: 1 }
const BLUE_300 = { r: 0.58, g: 0.77, b: 0.99, a: 1 }
const WHITE = { r: 1, g: 1, b: 1, a: 1 }
const INK = { r: 0.07, g: 0.09, b: 0.15, a: 1 }

function add(
  graph: SceneGraph,
  collectionId: string,
  id: string,
  name: string,
  type: Variable['type'],
  valuesByMode: Record<string, VariableValue>,
  extra: Partial<Variable> = {}
): void {
  graph.addVariable({
    id,
    name,
    type,
    collectionId,
    valuesByMode,
    description: '',
    hiddenFromPublishing: false,
    ...extra
  })
}

/** Primitives, a Theme with Light and Dark, and a Space collection with Compact. */
function designSystem(): SceneGraph {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'primitives',
    name: 'Primitives',
    modes: [{ modeId: 'base', name: 'Base' }],
    defaultModeId: 'base',
    variableIds: []
  })
  add(graph, 'primitives', 'blue-500', 'Blue/500', 'COLOR', { base: BLUE_500 })
  add(graph, 'primitives', 'blue-300', 'Blue/300', 'COLOR', { base: BLUE_300 })
  graph.addCollection({
    id: 'theme',
    name: 'Theme',
    modes: [
      { modeId: 'light', name: 'Light' },
      { modeId: 'dark', name: 'Dark' }
    ],
    defaultModeId: 'light',
    variableIds: []
  })
  add(graph, 'theme', 'primary', 'Primary', 'COLOR', {
    light: { aliasId: 'blue-500' },
    dark: { aliasId: 'blue-300' }
  })
  add(graph, 'theme', 'surface', 'Surface', 'COLOR', { light: WHITE, dark: INK })
  graph.addCollection({
    id: 'space',
    name: 'Space',
    modes: [
      { modeId: 'comfortable', name: 'Comfortable' },
      { modeId: 'compact', name: 'Compact', condition: '@media (max-width: 640px)' }
    ],
    defaultModeId: 'comfortable',
    variableIds: []
  })
  add(
    graph,
    'space',
    'gutter',
    'Gutter',
    'FLOAT',
    { comfortable: 24, compact: 16 },
    { unit: 'rem', scopes: ['GAP'] }
  )
  add(
    graph,
    'space',
    'page',
    'Page',
    'FLOAT',
    { comfortable: 32, compact: 32 },
    {
      scopes: ['WIDTH_HEIGHT'],
      expressions: { comfortable: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 32 } }
    }
  )
  return graph
}

describe('token stylesheet', () => {
  test('writes defaults to :root and every other mode under its condition', async () => {
    const { css, issues } = await tokenStylesheet(designSystem(), { format: 'css' })
    expect(issues).toEqual([])
    expect(css).toBe(
      dedent`
      :root {
        --color-blue-500: #3B82F5;
        --color-blue-300: #94C4FC;
        --color-primary: var(--color-blue-500);
        --color-surface: #FFFFFF;
        --spacing-gutter: 1.5rem;
        --spacing-page: clamp(1rem, 4vw, 2rem);
      }

      /* Theme: Dark */
      [data-theme="dark"] {
        --color-primary: var(--color-blue-300);
        --color-surface: #121726;
      }

      /* Space: Compact */
      @media (max-width: 640px) {
        :root {
          --spacing-gutter: 1rem;
          --spacing-page: 32px;
        }
      }
    ` + '\n'
    )
  })

  test('switches manual modes by the attribute the collection names', async () => {
    const graph = designSystem()
    const theme = graph.variableCollections.get('theme')
    if (theme) theme.modeAttribute = 'data-scheme'

    const { css } = await tokenStylesheet(graph, { format: 'css' })

    expect(css).toContain('[data-scheme="dark"] {')
    expect(css).not.toContain('data-theme')
  })

  test('declares an alias again where a mode changes what it points to', async () => {
    const graph = new SceneGraph()
    graph.addCollection({
      id: 'brand',
      name: 'Brand',
      modes: [
        { modeId: 'acme', name: 'Acme' },
        { modeId: 'globex', name: 'Globex' }
      ],
      defaultModeId: 'acme',
      variableIds: []
    })
    add(graph, 'brand', 'accent', 'Accent', 'COLOR', { acme: BLUE_500, globex: INK })
    graph.addCollection({
      id: 'semantic',
      name: 'Semantic',
      modes: [{ modeId: 'one', name: 'One' }],
      defaultModeId: 'one',
      variableIds: []
    })
    add(graph, 'semantic', 'link', 'Link', 'COLOR', { one: { aliasId: 'accent' } })
    add(graph, 'semantic', 'focus', 'Focus', 'COLOR', { one: { aliasId: 'link' } })

    const { css } = await tokenStylesheet(graph, { format: 'css' })

    expect(css).toContain(dedent`
      [data-brand="globex"] {
        --color-accent: #121726;
        --color-link: var(--color-accent);
        --color-focus: var(--color-link);
      }
    `)
  })

  test('name a mode with no letters or digits after its id, made safe for selectors', async () => {
    const graph = new SceneGraph()
    graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: '1:1', name: 'Day' },
        { modeId: '1:2', name: '🌙' }
      ],
      defaultModeId: '1:1',
      variableIds: []
    })
    add(graph, 'theme', 'surface', 'Surface', 'COLOR', { '1:1': WHITE, '1:2': INK })

    const { css, issues } = await tokenStylesheet(graph, { format: 'tailwind' })

    expect(issues).toEqual([])
    expect(css).toContain('[data-theme="mode-1-2"] {')
    expect(css).toContain(
      '@custom-variant mode-1-2 (&:where([data-theme="mode-1-2"], [data-theme="mode-1-2"] *));'
    )
  })

  test('numbers modes whose names slug alike, so neither overrides the other', async () => {
    const graph = new SceneGraph()
    graph.addCollection({
      id: 'theme',
      name: 'Theme',
      modes: [
        { modeId: 'light', name: 'Light' },
        { modeId: 'dark', name: 'Dark' },
        { modeId: 'dark-alt', name: 'dark!' }
      ],
      defaultModeId: 'light',
      variableIds: []
    })
    add(graph, 'theme', 'surface', 'Surface', 'COLOR', {
      light: WHITE,
      dark: INK,
      'dark-alt': BLUE_500
    })

    const { css, issues } = await tokenStylesheet(graph, { format: 'tailwind' })

    expect(issues).toEqual([])
    expect(css).toContain('[data-theme="dark"] {\n  --color-surface: #121726;')
    expect(css).toContain('[data-theme="dark-2"] {\n  --color-surface: #3B82F5;')
    expect(css).toContain('@custom-variant dark (')
    expect(css).toContain('@custom-variant dark-2 (')
  })

  test('reports and skips what cannot be written as CSS', async () => {
    const graph = new SceneGraph()
    graph.addCollection({
      id: 'misc',
      name: 'Misc',
      modes: [
        { modeId: 'a', name: 'A' },
        { modeId: 'b', name: 'B', condition: '.x } body { display: none' }
      ],
      defaultModeId: 'a',
      variableIds: []
    })
    add(graph, 'misc', 'flag', 'Flag', 'BOOLEAN', { a: true, b: false })
    add(
      graph,
      'misc',
      'gap',
      'Gap',
      'FLOAT',
      { a: 8, b: 4 },
      {
        expressions: { a: { css: '1px; } body { display: none', resolved: 8 } }
      }
    )
    add(graph, 'misc', 'label', 'Label', 'STRING', { a: 'Say "hi"', b: 'Bye' })

    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(css).toBe(':root {\n  --label: "Say \\"hi\\"";\n}\n')
    expect(issues.map((issue) => issue.message)).toEqual([
      'Flag is a boolean, which CSS has no value for',
      'Gap is not a valid CSS declaration: --gap: 1px; } body { display: none',
      'Misc: B has a condition that is not a selector or a @media, @supports or @container query: .x } body { display: none'
    ])
  })

  test('declares the value of a deleted variable an alias reaches, in every mode', async () => {
    const graph = designSystem()
    graph.deleteVariable('blue-500')
    graph.deleteVariable('blue-300')

    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(issues).toEqual([])
    expect(css).toContain('--color-primary: #3B82F5;')
    expect(css).toContain('--color-primary: #94C4FC;')
    expect(css).not.toContain('--color-blue-')
  })

  test('reports deleted variables that alias each other', async () => {
    const graph = designSystem()
    add(graph, 'primitives', 'loop', 'Loop', 'COLOR', { base: { aliasId: 'blue-500' } })
    add(graph, 'primitives', 'blue-500', 'Blue/500', 'COLOR', { base: { aliasId: 'loop' } })
    graph.deleteVariable('loop')
    graph.deleteVariable('blue-500')

    const { issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(issues.map((issue) => issue.message)).toContain(
      'Primary aliases deleted Blue/500, which aliases deleted Loop, which aliases deleted variables that alias each other'
    )
  })

  test('names the deleted variable an alias reaches when that one has no value', async () => {
    const graph = designSystem()
    add(graph, 'primitives', 'blue-500', 'Blue/500', 'COLOR', {})
    graph.deleteVariable('blue-500')

    const { issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(issues.map((issue) => issue.message)).toEqual([
      'Primary aliases deleted Blue/500, which has no value in this mode'
    ])
  })

  test('declares an alias to a deleted variable again in the modes of that variable', async () => {
    const graph = designSystem()
    graph.addCollection({
      id: 'brand',
      name: 'Brand',
      modes: [
        { modeId: 'a', name: 'A' },
        { modeId: 'b', name: 'B' }
      ],
      defaultModeId: 'a',
      variableIds: []
    })
    add(graph, 'brand', 'accent', 'Accent', 'COLOR', { a: BLUE_500, b: BLUE_300 })
    add(graph, 'theme', 'primary', 'Primary', 'COLOR', {
      light: { aliasId: 'accent' },
      dark: { aliasId: 'accent' }
    })
    graph.deleteVariable('accent')

    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(issues).toEqual([])
    expect(css).toContain('[data-brand="b"] {\n  --color-primary: #94C4FC;\n}')
  })

  test('declares a chain through a deleted variable again where its live end changes', async () => {
    const graph = designSystem()
    graph.addCollection({
      id: 'palette',
      name: 'Palette',
      modes: [
        { modeId: 'x', name: 'X' },
        { modeId: 'y', name: 'Y' }
      ],
      defaultModeId: 'x',
      variableIds: []
    })
    add(graph, 'palette', 'live', 'Live', 'COLOR', { x: BLUE_500, y: BLUE_300 })
    add(graph, 'theme', 'middle', 'Middle', 'COLOR', {
      light: { aliasId: 'live' },
      dark: { aliasId: 'live' }
    })
    add(graph, 'theme', 'primary', 'Primary', 'COLOR', {
      light: { aliasId: 'middle' },
      dark: { aliasId: 'blue-300' }
    })
    graph.deleteVariable('middle')

    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })

    expect(issues).toEqual([])
    expect(css).toContain(
      '[data-palette="y"] {\n  --color-primary: var(--color-live);\n  --color-live: #94C4FC;\n}'
    )
  })

  test('gives a deleted collection no mode scope of its own', async () => {
    const graph = designSystem()
    graph.addCollection({
      id: 'old',
      name: 'Old',
      modes: [
        { modeId: 'old-light', name: 'Light' },
        { modeId: 'old-dark', name: 'Dark' }
      ],
      defaultModeId: 'old-light',
      variableIds: []
    })
    add(graph, 'old', 'old-ink', 'Ink', 'COLOR', { 'old-light': INK, 'old-dark': WHITE })
    add(graph, 'theme', 'text', 'Text', 'COLOR', {
      light: { aliasId: 'old-ink' },
      dark: { aliasId: 'old-ink' }
    })
    graph.deleteCollection('old')

    const { css } = await tokenStylesheet(graph, { format: 'tailwind' })

    expect(css).toContain('@custom-variant dark (')
    expect(css).not.toContain('theme-dark')
    expect(css).not.toContain('/* Old: Dark */')
  })

  test('declares an alias again where a deleted variable it reaches changes its expression', async () => {
    const graph = designSystem()
    add(
      graph,
      'space',
      'base-gap',
      'Base gap',
      'FLOAT',
      { comfortable: 8, compact: 8 },
      {
        unit: 'px',
        expressions: {
          compact: { css: 'clamp(4px, 1vw, 8px)' }
        }
      }
    )
    add(
      graph,
      'theme',
      'card-gap',
      'Card gap',
      'FLOAT',
      {
        light: { aliasId: 'base-gap' },
        dark: { aliasId: 'base-gap' }
      },
      { unit: 'px' }
    )
    graph.deleteVariable('base-gap')

    const { css } = await tokenStylesheet(graph, { format: 'css' })

    expect(css).toMatch(/@media \(max-width: 640px\) \{[^}]*--card-gap: clamp\(4px, 1vw, 8px\);/)
  })

  test('puts namespaced tokens in @theme, so Tailwind generates utilities and mode variants', async () => {
    const { css, issues } = await tokenStylesheet(designSystem(), { format: 'tailwind' })
    expect(issues).toEqual([])
    expect(css).toStartWith('@theme {\n  --color-blue-500: #3B82F5;')
    expect(css).toContain(
      '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));'
    )
    expect(css).toContain('@custom-variant compact (@media (max-width: 640px));')

    const compiled = await compileTailwindCSS(['bg-primary', 'gap-gutter', 'dark:bg-surface'], {
      css
    })
    expect(compiled).toContain('background-color: var(--color-primary)')
    expect(compiled).toContain('gap: var(--spacing-gutter)')
    expect(compiled).toMatch(/:where\(\[data-theme="dark"\], \[data-theme="dark"\] \*\)/)
  })
})
