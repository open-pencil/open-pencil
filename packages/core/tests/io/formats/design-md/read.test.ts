import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { readTokenSources } from '#core/io/formats/design-md'
import {
  defaultTokenImportOptions,
  importTokensIntoGraph,
  planTokenImport
} from '#core/io/formats/design-tokens'

import { HERITAGE } from './fixture'

async function imported(markdown: string, path = 'DESIGN.md') {
  const bundle = await readTokenSources([{ path, text: markdown }])
  const graph = new SceneGraph()
  const plan = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))
  const { styleNodeIds } = importTokensIntoGraph(graph, graph.getPages()[0].id, plan)
  const style = (name: string) =>
    styleNodeIds.map((id) => graph.getNode(id)).find((node) => node?.name === name)
  const variable = (name: string) => {
    const found = graph.getLiveVariables().find((candidate) => candidate.name === name)
    if (!found) throw new Error(`No variable ${name}`)
    return found
  }
  return { bundle, plan, graph, variable, style }
}

describe('reading a DESIGN.md', () => {
  test('its tokens become one collection named after the design system', async () => {
    const { bundle } = await imported(HERITAGE)
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Heritage'])
    expect(bundle.collections[0].modes[0].tokens.map((token) => token.name)).toEqual([
      'colors/primary',
      'colors/tertiary',
      'colors/on-tertiary',
      'colors/light/surface',
      'spacing/sm',
      'spacing/lg',
      'spacing/columns',
      'motion/fast/duration',
      'motion/fast/timingFunction',
      'rounded/sm',
      'rounded/md'
    ])
    expect(bundle.composites.map((token) => token.name)).toEqual([
      'typography/h1',
      'typography/body-md'
    ])
  })

  test('colors, lengths, and motion become variables, references aliases', async () => {
    const { graph, variable } = await imported(HERITAGE)
    const modeId = (name: string) => Object.keys(variable(name).valuesByMode)[0]
    const value = (name: string) => variable(name).valuesByMode[modeId(name)]
    expect(value('colors/on-tertiary')).toEqual({ aliasId: variable('colors/primary').id })
    expect(
      graph.resolveVariable(variable('colors/tertiary').id, modeId('colors/tertiary'))
    ).toEqual({ r: 184 / 255, g: 66 / 255, b: 46 / 255, a: 1 })
    expect(variable('rounded/sm').scopes).toEqual(['CORNER_RADIUS'])
    expect(variable('spacing/sm').scopes).toEqual(['GAP'])
    // A bare number is pixels; rem keeps its unit.
    expect(value('rounded/md')).toBe(8)
    expect(value('spacing/lg')).toBe(24)
    expect(variable('spacing/lg').unit).toBe('rem')
    // A bare number in spacing is a count, such as columns, with no scope.
    expect(value('spacing/columns')).toBe(12)
    expect(variable('spacing/columns').scopes).toBeUndefined()
    expect(variable('motion/fast/duration').type).toBe('TIMING')
    expect(value('motion/fast/duration')).toBe(0.15)
    expect(variable('motion/fast/timingFunction').type).toBe('EASING')
  })

  test('typography becomes text styles, em kept as a share of the font size', async () => {
    const { style } = await imported(HERITAGE)
    expect(style('typography/h1')).toMatchObject({
      fontFamily: 'Public Sans',
      fontSize: 48,
      fontWeight: 700,
      lineHeight: { value: 110, unit: 'PERCENT' },
      letterSpacing: { value: -2, unit: 'PERCENT' }
    })
  })

  test('a group named after a field holds tokens, not a value', async () => {
    const markdown = [
      '---',
      'name: Groups',
      'typography:',
      '  scale:',
      '    fontSize:',
      '      body:',
      '        fontFamily: Inter',
      '        fontSize: 16px',
      'motion:',
      '  base:',
      '    duration:',
      '      fast:',
      '        duration: 150ms',
      '---',
      '',
      '# Groups',
      ''
    ].join('\n')
    const { style, variable } = await imported(markdown)
    expect(style('typography/scale/fontSize/body')).toMatchObject({
      fontFamily: 'Inter',
      fontSize: 16
    })
    expect(variable('motion/base/duration/fast/duration').type).toBe('TIMING')
  })

  test('keys with no variable or style are listed, and yaml blocks of the body are read', async () => {
    const { bundle } = await imported(HERITAGE)
    expect(bundle.issues).toEqual([
      { kind: 'unread-key', file: 'DESIGN.md', key: 'typography.body-md.fontFeature' },
      { kind: 'unread-key', file: 'DESIGN.md', key: 'components' }
    ])
  })

  test('a key a yaml block gives again is left out, as each key appears once', async () => {
    const { bundle } = await imported(
      '---\ncolors:\n  primary: "#000000"\n---\n\n```yaml\ncolors:\n  primary: "#ffffff"\n```\n'
    )
    expect(bundle.issues).toEqual([{ kind: 'duplicate-key', file: 'DESIGN.md', key: 'colors' }])
    expect(bundle.collections[0].modes[0].tokens[0].value).toBe('#000000')
  })

  test('YAML that does not read makes the file invalid', async () => {
    const { bundle } = await imported('---\ncolors: [\n---\n', 'docs/DESIGN.md')
    expect(bundle.issues).toEqual([{ kind: 'invalid-file', file: 'docs/DESIGN.md' }])
    expect(bundle.collections).toEqual([])
  })

  test('Markdown reads beside W3C token files', async () => {
    const bundle = await readTokenSources([
      { path: 'DESIGN.md', text: HERITAGE },
      {
        path: 'Brand/Light.tokens.json',
        text: JSON.stringify({ accent: { $type: 'color', $value: '#ff0000' } })
      }
    ])
    expect(bundle.collections.map((collection) => collection.name).sort()).toEqual([
      'Brand',
      'Heritage'
    ])
  })

  test('two files of one design system and long names that differ at the end are both read', async () => {
    const stem = 'a'.repeat(240)
    const theme = (color: string) => `---\nname: Theme\ncolors:\n  accent: "${color}"\n---\n`
    const bundle = await readTokenSources([
      { path: `${stem}.md`, text: theme('#ff0000') },
      { path: `${stem}.markdown`, text: theme('#0000ff') }
    ])
    expect(bundle.collections.map((collection) => collection.name)).toEqual(['Theme', 'Theme'])
  })

  test('YAML whose groups contain themselves, or expand without bound, is refused', async () => {
    const cyclic = await readTokenSources([
      { path: 'DESIGN.md', text: '---\ncolors: &c\n  self: *c\n---\n' }
    ])
    expect(cyclic.issues).toEqual([{ kind: 'invalid-file', file: 'DESIGN.md' }])
    const anchors = ['  a0: &a0 { x: "#000000", y: "#000000" }']
    for (let level = 1; level <= 25; level++)
      anchors.push(`  a${level}: &a${level} { left: *a${level - 1}, right: *a${level - 1} }`)
    const bomb = await readTokenSources([
      { path: 'DESIGN.md', text: `---\ncolors:\n${anchors.join('\n')}\n---\n` }
    ])
    expect(bomb.issues).toEqual([{ kind: 'invalid-file', file: 'DESIGN.md' }])
    // Groups count too: a chain of empty groups holds no token and still expands.
    const empty = ['  a0: &a0 {}']
    for (let level = 1; level <= 25; level++)
      empty.push(`  a${level}: &a${level} { left: *a${level - 1}, right: *a${level - 1} }`)
    const groups = await readTokenSources([
      { path: 'DESIGN.md', text: `---\ncolors:\n${empty.join('\n')}\n---\n` }
    ])
    expect(groups.issues).toEqual([{ kind: 'invalid-file', file: 'DESIGN.md' }])
  })

  test('a malformed em length is not read as a number', async () => {
    const { style } = await imported(
      '---\ntypography:\n  body:\n    fontFamily: Inter\n    fontSize: 16px\n    lineHeight: 1..2em\n---\n'
    )
    // It does not read, so the style keeps an automatic line height.
    expect(style('typography/body')?.lineHeight).toBeNull()
  })

  test('a token named __proto__ is a token like any other', async () => {
    const { bundle } = await imported('---\ncolors:\n  __proto__:\n    toString: "#ffffff"\n---\n')
    expect({}.toString).toBe(Object.prototype.toString)
    expect(bundle.collections[0]?.modes[0]?.tokens.map((token) => token.name)).toEqual([
      'colors/__proto__/toString'
    ])
  })

  test('two DESIGN.md files of one name both import', async () => {
    const bundle = await readTokenSources([
      { path: 'a/DESIGN.md', text: '---\ncolors:\n  a: "#000000"\n---\n' },
      { path: 'b/DESIGN.md', text: '---\ncolors:\n  b: "#ffffff"\n---\n' }
    ])
    const names = bundle.collections.flatMap((collection) =>
      collection.modes.flatMap((mode) => mode.tokens.map((token) => token.name))
    )
    expect(names.sort()).toEqual(['colors/a', 'colors/b'])
  })
})
