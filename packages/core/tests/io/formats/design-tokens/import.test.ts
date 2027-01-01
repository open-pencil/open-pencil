import { describe, expect, test } from 'bun:test'

import { SceneGraph, type ColorProfile } from '@open-pencil/scene-graph'

import {
  defaultTokenImportOptions,
  importTokensIntoGraph,
  OPENPENCIL_EXTENSION,
  planTokenImport,
  readDesignTokens,
  type DesignTokenSourceFile
} from '#core/io/formats/design-tokens'

function files(entries: Record<string, unknown>): DesignTokenSourceFile[] {
  return Object.entries(entries).map(([path, content]) => ({
    path,
    text: typeof content === 'string' ? content : JSON.stringify(content)
  }))
}

function plan(input: DesignTokenSourceFile[], profile: ColorProfile = 'srgb') {
  const graph = new SceneGraph()
  graph.documentColorSpace = profile
  const bundle = readDesignTokens(input)
  return { bundle, plan: planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle)) }
}

describe('reading token files', () => {
  test('a file per mode makes a collection named after its folder', () => {
    const bundle = readDesignTokens(
      files({
        'Brand/Light.tokens.json': { color: { $type: 'color', bg: { $value: '#ffffff' } } },
        'Brand/Dark.tokens.json': { color: { $type: 'color', bg: { $value: '#000000' } } }
      })
    )

    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Brand'])
    expect(bundle.collections[0].modes.map((mode) => [mode.name, mode.tokens[0].name])).toEqual([
      ['Light', 'color/bg'],
      ['Dark', 'color/bg']
    ])
  })

  test('a resolver makes a collection of each modifier and of each set', () => {
    const bundle = readDesignTokens(
      files({
        'tokens.resolver.json': {
          version: '2025-11-01',
          sets: { Core: { sources: [{ $ref: 'core.json' }] } },
          modifiers: {
            Theme: {
              contexts: { light: [{ $ref: 'light.json' }], dark: [{ $ref: 'dark.json' }] },
              default: 'dark'
            }
          },
          resolutionOrder: [{ $ref: '#/sets/Core' }, { $ref: '#/modifiers/Theme' }]
        },
        'core.json': { space: { $type: 'dimension', md: { $value: { value: 1, unit: 'rem' } } } },
        'light.json': { surface: { $type: 'color', $value: '{palette.white}' } },
        'dark.json': { surface: { $type: 'color', $value: '{palette.black}' } }
      })
    )

    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Core', 'Theme'])
    expect(bundle.collections[1].modes.map((mode) => [mode.name, mode.isDefault])).toEqual([
      ['light', false],
      ['dark', true]
    ])
  })

  test('a resolver finds files picked without their folders by name', () => {
    const bundle = readDesignTokens(
      files({
        'tokens.resolver.json': {
          version: '2025-11-01',
          sets: { Core: { sources: [{ $ref: 'Core/Mode 1.tokens.json' }] } },
          resolutionOrder: [{ $ref: '#/sets/Core' }]
        },
        'Mode 1.tokens.json': { gap: { $type: 'number', $value: 4 } }
      })
    )

    expect(bundle.issues).toEqual([])
    expect(bundle.collections[0].modes[0].tokens.map((token) => token.name)).toEqual(['gap'])
  })

  test('a resolver ref is relative to its file, from the top with `/`, and never above the top', () => {
    const tokens = (name: string) => ({ [name]: { $type: 'number', $value: 1 } })
    const bundle = readDesignTokens(
      files({
        'Theme\\Sub\\tokens.resolver.json': {
          version: '2025-11-01',
          sets: {
            Nested: { sources: [{ $ref: 'shared.json' }] },
            Sibling: { sources: [{ $ref: '../shared.json' }] },
            Top: { sources: [{ $ref: '/shared.json' }] },
            Above: { sources: [{ $ref: '../../../../shared.json' }] }
          },
          resolutionOrder: ['Nested', 'Sibling', 'Top', 'Above'].map((name) => ({
            $ref: `#/sets/${name}`
          }))
        },
        'shared.json': tokens('top'),
        'Theme/shared.json': tokens('theme'),
        'Theme/Sub/shared.json': tokens('sub')
      })
    )

    expect(bundle.issues).toEqual([])
    expect(
      bundle.collections.map((collection) => [collection.name, collection.modes[0].tokens[0].name])
    ).toEqual([
      ['Nested', 'sub'],
      ['Sibling', 'theme'],
      ['Top', 'top'],
      ['Above', 'top']
    ])
  })

  test('Tokens Studio themes become modes of their group, and the sets they refer to collections', () => {
    const bundle = readDesignTokens(
      files({
        'tokens.json': {
          core: { blue: { $type: 'color', $value: '#0066cc' } },
          light: { accent: { $type: 'color', $value: '{blue}' } },
          dark: { accent: { $type: 'color', $value: '#ffffff' } },
          $themes: [
            {
              name: 'Light',
              group: 'Theme',
              selectedTokenSets: { core: 'source', light: 'enabled' }
            },
            { name: 'Dark', group: 'Theme', selectedTokenSets: { core: 'source', dark: 'enabled' } }
          ]
        }
      })
    )

    expect(bundle.collections.map((collection) => collection.name)).toEqual(['core', 'Theme'])
    expect(bundle.collections[1].modes.map((mode) => mode.name)).toEqual(['Light', 'Dark'])
  })

  test('a mode named $themes is still an ordinary token file', () => {
    const bundle = readDesignTokens(
      files({ 'Brand/$themes.tokens.json': { gap: { $type: 'number', $value: 4 } } })
    )

    expect(bundle.issues).toEqual([])
    const mode = bundle.collections[0].modes[0]
    expect(mode.name).toBe('$themes')
    expect(mode.tokens[0].value).toBe(4)
  })

  test('reports a missing enabled set once and does not take it from another folder', () => {
    const bundle = readDesignTokens(
      files({
        'brand/$themes.json': [
          { name: 'Light', selectedTokenSets: { night: 'enabled', unused: 'disabled' } },
          { name: 'Dark', selectedTokenSets: { night: 'enabled' } }
        ],
        'other/night.json': { gap: { $type: 'number', $value: 4 } }
      })
    )

    expect(bundle.issues).toEqual([
      { kind: 'missing-file', file: 'brand/night.json', from: 'brand/$themes.json' }
    ])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['other'])
  })

  test('reports a missing source once even when another theme disables it', () => {
    const bundle = readDesignTokens(
      files({
        'Brand/$THEMES.JSON': [
          { name: 'Light', selectedTokenSets: { core: 'source', day: 'enabled' } },
          { name: 'Dark', selectedTokenSets: { core: 'source', unused: 'disabled' } },
          { name: 'Plain', selectedTokenSets: { core: 'disabled', './core': 'source' } }
        ],
        'Brand/day.json': { gap: { $type: 'number', $value: 4 } }
      })
    )

    expect(bundle.issues).toEqual([
      { kind: 'missing-file', file: 'Brand/core.json', from: 'Brand/$THEMES.JSON' }
    ])
  })

  test('two theme files can share a source collection and an enabled set', () => {
    const selectedTokenSets = { '../core': 'source', '../day': 'enabled' }
    const bundle = readDesignTokens(
      files({
        'A/$themes.json': [{ group: 'A', name: 'Light', selectedTokenSets }],
        'B/$themes.json': [{ group: 'B', name: 'Light', selectedTokenSets }],
        'core.json': { unit: { $type: 'number', $value: 4 } },
        'day.json': { gap: { $type: 'number', $value: '{unit}' } }
      })
    )

    expect(bundle.issues).toEqual([])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['../core', 'A', 'B'])
  })

  test('a set enabled in any theme is never a separate source collection', () => {
    const core = { unit: { $type: 'number', $value: 4 } }
    const day = { gap: { $type: 'number', $value: '{unit}' } }
    const a = {
      group: 'A',
      name: 'Light',
      selectedTokenSets: { '../core': 'source', '../day': 'enabled' }
    }
    const b = { group: 'B', name: 'Base', selectedTokenSets: { '../core': 'enabled' } }
    const themes = files({ 'A/$themes.json': [a], 'B/$themes.json': [b] })
    const sets = files({ 'core.json': core, 'day.json': day })

    for (const order of [themes, [...themes].reverse()]) {
      const { bundle, plan: result } = plan([...order, ...sets])
      const names = bundle.collections.map((collection) => collection.name)
      expect(names.toSorted()).toEqual(['A', 'B'])
      expect(result.collections[names.indexOf('A')].variables[0].values).toEqual([
        { kind: 'alias', target: { kind: 'planned', collection: names.indexOf('B'), variable: 0 } }
      ])
    }

    const selectedTokenSets = { core: 'enabled', './core': 'source' }
    const bundle = readDesignTokens(
      files({ '$themes.json': [{ name: 'Base', selectedTokenSets }], 'core.json': core })
    )
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Themes'])
  })

  test('an invalid loose file does not hide a set picked without its folder', () => {
    const bundle = readDesignTokens(
      files({
        '$themes.json': [{ name: 'Light', selectedTokenSets: { 'folder/day': 'enabled' } }],
        'day.json': { gap: { $type: 'number', $value: 4 } },
        'broken.json': '{'
      })
    )

    expect(bundle.issues).toEqual([{ kind: 'invalid-file', file: 'broken.json' }])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Themes'])
  })

  test('a standalone theme finds a set picked without its folder', () => {
    const bundle = readDesignTokens(
      files({
        '$themes.json': [{ name: 'Light', selectedTokenSets: { 'folder/day': 'enabled' } }],
        'day.json': { gap: { $type: 'number', $value: 4 } }
      })
    )

    expect(bundle.issues).toEqual([])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Themes'])
    expect(bundle.collections[0].modes[0].tokens[0].value).toBe(4)
  })

  test('a standalone $themes.json resolves sets relative to its folder', () => {
    const bundle = readDesignTokens(
      files({
        'brand/$themes.json': [
          { name: 'Light', group: 'Theme', selectedTokenSets: { day: 'enabled' } },
          { name: 'Dark', group: 'Theme', selectedTokenSets: { night: 'enabled' } }
        ],
        'brand/day.json': { bg: { $type: 'color', $value: '#ffffff' } },
        'brand/night.json': { bg: { $type: 'color', $value: '#000000' } }
      })
    )

    expect(bundle.issues).toEqual([])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Theme'])
    expect(bundle.collections[0].modes.map((mode) => [mode.name, mode.tokens[0].value])).toEqual([
      ['Light', '#ffffff'],
      ['Dark', '#000000']
    ])
  })

  test("a Tokens Studio folder's $metadata.json is not a mode of the sets no theme uses", () => {
    const bundle = readDesignTokens(
      files({
        'tokens/$metadata.json': { tokenSetOrder: ['day', 'extra'] },
        'tokens/$themes.json': [{ name: 'Light', selectedTokenSets: { day: 'enabled' } }],
        'tokens/day.json': { gap: { $type: 'number', $value: 4 } },
        'tokens/extra.json': { unit: { $type: 'number', $value: 8 } }
      })
    )

    expect(bundle.issues).toEqual([])
    expect(
      bundle.collections.map(({ name, modes }) => [name, modes.map((mode) => mode.name)])
    ).toEqual([
      ['Themes', ['Light']],
      ['tokens', ['extra']]
    ])
    expect(bundle.collections[1].modes[0].isDefault).toBe(true)
  })

  test('reports an invalid standalone theme without losing other token files', () => {
    const bundle = readDesignTokens(
      files({ '$themes.json': [42], 'ok.json': { gap: { $type: 'number', $value: 4 } } })
    )

    expect(bundle.issues).toEqual([{ kind: 'invalid-file', file: '$themes.json' }])
    expect(bundle.collections).toHaveLength(1)
  })

  test('a file that is not JSON is reported and the rest still read', () => {
    const bundle = readDesignTokens(
      files({ 'broken.json': '{', 'ok.tokens.json': { gap: { $type: 'number', $value: 4 } } })
    )

    expect(bundle.issues).toEqual([{ kind: 'invalid-file', file: 'broken.json' }])
    expect(bundle.collections).toHaveLength(1)
  })
})

describe('planning an import', () => {
  test("tokens named like a library's collection make one of the file's own", () => {
    const graph = new SceneGraph()
    const library = graph.createCollection('Tokens')
    library.key = 'bf3948d3'
    const own = graph.createCollection('Spacing')
    const bundle = readDesignTokens(
      files({
        'Tokens/Default.tokens.json': { color: { $type: 'color', brand: { $value: '#2563eb' } } },
        'Spacing/Default.tokens.json': {
          gap: { $type: 'dimension', $value: { value: 4, unit: 'px' } }
        }
      })
    )

    const [tokens, spacing] = defaultTokenImportOptions(graph, bundle).collections
    expect(tokens.target).toEqual({ kind: 'new', name: 'Tokens' })
    expect(spacing.target).toEqual({ kind: 'existing', collectionId: own.id })
  })

  test('values from other tools convert into canvas units, sRGB and seconds', () => {
    const { plan: result } = plan(
      files({
        'Tokens/Default.tokens.json': {
          space: { $type: 'dimension', md: { $value: { value: 1.5, unit: 'rem' } } },
          brand: { $type: 'color', $value: { colorSpace: 'oklch', components: [0.6, 0.15, 250] } },
          weight: { $type: 'fontWeight', $value: 'semi-bold' },
          quick: { $type: 'duration', $value: { value: 150, unit: 'ms' } }
        }
      })
    )

    const byName = Object.fromEntries(
      result.collections[0].variables.map((variable) => [variable.name, variable])
    )
    expect(byName['space/md']).toMatchObject({
      type: 'FLOAT',
      unit: 'rem',
      values: [{ value: 24 }]
    })
    expect(byName.weight).toMatchObject({ values: [{ value: 600 }], scopes: ['FONT_STYLE'] })
    expect(byName.quick).toMatchObject({ type: 'TIMING', values: [{ value: 0.15 }] })
    expect(byName.brand.values[0]).toMatchObject({ kind: 'literal' })
  })

  test("colors keep sRGB numbers and convert other spaces into the document's profile", () => {
    const tokens = files({
      'Tokens/Default.tokens.json': {
        hex: { $type: 'color', $value: '#ff0000' },
        vivid: { $type: 'color', $value: { colorSpace: 'display-p3', components: [1, 0, 0] } }
      }
    })
    const values = (profile: ColorProfile) =>
      Object.fromEntries(
        plan(tokens, profile).plan.collections[0].variables.map((variable) => [
          variable.name,
          variable.values[0]
        ])
      )
    const p3 = values('display-p3')
    // Hex is the document's own numbers, as Figma takes it; a P3 color is P3 red in a P3 document.
    expect(p3.hex).toMatchObject({ value: { r: 1, g: 0, b: 0 } })
    expect(p3.vivid).toMatchObject({ value: { r: 1, g: 0, b: 0 } })
    // An sRGB document cannot show it, so it takes the nearest red sRGB can, in range.
    const srgb = values('srgb').vivid as { value: { r: number; g: number; b: number } }
    expect(srgb.value.r).toBeLessThanOrEqual(1)
    expect(srgb.value.g).toBeGreaterThanOrEqual(0)
  })

  test('an untyped alias takes the type of what it points at', () => {
    const { plan: result } = plan(
      files({
        'Tokens/Default.tokens.json': {
          base: { $type: 'color', $value: '#0066cc' },
          link: { $value: '{base}' }
        }
      })
    )

    expect(
      result.collections[0].variables.map((variable) => [variable.name, variable.type])
    ).toEqual([
      ['base', 'COLOR'],
      ['link', 'COLOR']
    ])
    expect(result.collections[0].variables[1].values).toEqual([
      { kind: 'alias', target: { kind: 'planned', collection: 0, variable: 0 } }
    ])
  })

  test('a token that is also a group keeps its name through `$root`', () => {
    const { plan: result } = plan(
      files({
        'Tokens/Default.tokens.json': {
          space: {
            $type: 'number',
            $root: { $value: 8 },
            small: { $value: 4 },
            half: { $value: '{space.$root}' }
          }
        }
      })
    )

    expect(result.collections[0].variables.map((variable) => variable.name)).toEqual([
      'space',
      'space/small',
      'space/half'
    ])
  })

  test('an alias to a collection whose name repeats points into the first one', () => {
    const token = (path: string, value: unknown, extensions: Record<string, unknown> = {}) => ({
      path: path.split('.'),
      name: path,
      type: 'color',
      value,
      description: undefined,
      extensions
    })
    const theme = (tokens: ReturnType<typeof token>[]) => ({
      name: 'Theme',
      modeAttribute: undefined,
      modes: [{ name: 'Light', isDefault: true, condition: undefined, tokens }]
    })
    const bundle = {
      collections: [
        theme([token('brand', '#0066cc')]),
        theme([token('other', '#ffffff'), token('extra', '#000000')]),
        {
          ...theme([
            token('link', '{brand}', {
              'com.figma.aliasData': { targetVariableName: 'brand', targetVariableSetName: 'Theme' }
            })
          ]),
          name: 'Links'
        }
      ],
      composites: [],
      issues: []
    }
    const graph = new SceneGraph()

    const result = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))

    expect(result.collections[2].variables[0].values).toEqual([
      { kind: 'alias', target: { kind: 'planned', collection: 0, variable: 0 } }
    ])
  })

  test('an alias to a collection left out is missing, not bound to the same path elsewhere', () => {
    const graph = new SceneGraph()
    const other = graph.createCollection('Other')
    graph.createVariable('blue/500', 'COLOR', other.id, { r: 1, g: 0, b: 0, a: 1 })
    const bundle = readDesignTokens(
      files({
        'Primitives/Value.tokens.json': { blue: { 500: { $type: 'color', $value: '#3b82f6' } } },
        'Theme/Light.tokens.json': {
          accent: {
            $type: 'color',
            $value: '{blue.500}',
            $extensions: {
              'com.figma.aliasData': {
                targetVariableName: 'blue/500',
                targetVariableSetName: 'Primitives'
              }
            }
          }
        }
      })
    )
    const options = defaultTokenImportOptions(graph, bundle)
    options.collections[0].target = { kind: 'skip' }

    const result = planTokenImport(graph, bundle, options)

    expect(result.skipped).toContainEqual({
      name: 'accent',
      collection: 'Theme',
      reason: 'missing-alias'
    })
  })

  test('composite tokens other than typography and shadow are skipped with a reason', () => {
    const { plan: result } = plan(
      files({
        'styles.tokens.json': {
          card: {
            $type: 'border',
            $value: { color: '#000', width: { value: 1, unit: 'px' }, style: 'solid' }
          },
          lift: {
            $type: 'shadow',
            $value: {
              color: '#00000040',
              offsetX: { value: 0, unit: 'px' },
              offsetY: { value: 2, unit: 'px' },
              blur: { value: 4, unit: 'px' },
              spread: { value: 0, unit: 'px' }
            }
          }
        }
      })
    )

    expect(result.skipped).toEqual([
      { name: 'card', collection: undefined, reason: 'unsupported-type' }
    ])
    expect(result.styles).toMatchObject([
      {
        kind: 'EFFECT',
        name: 'lift',
        fields: { effects: [{ type: 'DROP_SHADOW', offset: { x: 0, y: 2 }, radius: 4 }] }
      }
    ])
  })
})

describe('applying an import', () => {
  test('a library variable keeps the publishing flag its file saved, while its value updates', () => {
    const graph = new SceneGraph()
    const library = graph.createCollection('Brand')
    library.key = 'brand-collection'
    const accent = graph.createVariable('accent', 'COLOR', library.id, {
      r: 0,
      g: 0,
      b: 1,
      a: 1
    })
    Object.assign(accent, { key: 'brand-accent', hiddenFromPublishing: true })
    const bundle = readDesignTokens(
      files({
        'Brand/Default.tokens.json': {
          accent: {
            $type: 'color',
            $value: '#ff0000',
            $extensions: { [OPENPENCIL_EXTENSION]: { hiddenFromPublishing: false } }
          }
        }
      })
    )
    const options = defaultTokenImportOptions(graph, bundle)
    options.collections[0] = {
      target: { kind: 'existing', collectionId: library.id },
      modes: [{ kind: 'existing', modeId: library.defaultModeId }]
    }

    importTokensIntoGraph(graph, graph.getPages()[0].id, planTokenImport(graph, bundle, options))

    expect(accent.valuesByMode[library.defaultModeId]).toEqual({ r: 1, g: 0, b: 0, a: 1 })
    expect(accent.hiddenFromPublishing).toBe(true)
  })
})
