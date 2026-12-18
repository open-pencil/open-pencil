import { expect, test } from 'bun:test'

import { instanceKey, SPEC_BUNDLE_FORMAT } from '@open-pencil/comark'
import {
  createSpecNode,
  exportSpecBundle,
  readSpecMarkdown,
  redrawSpecTokens,
  renderSpecMarkdown,
  specTokenVariables
} from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'
import { imageDataURL } from '@open-pencil/scene-graph/images'

function tokenGraph() {
  const graph = new SceneGraph()
  const colors = graph.createCollection('Colors')
  const primary = graph.createVariable('color/primary', 'COLOR', colors.id, {
    r: 0.2,
    g: 0.4,
    b: 1,
    a: 1
  })
  const sizes = graph.createCollection('Sizes')
  const gap = graph.createVariable('gap', 'FLOAT', sizes.id, 8)
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  return { graph, spec, primary, gap }
}

test('a token shows its variable value, bound to the variable', async () => {
  const { graph, spec, primary, gap } = tokenGraph()
  await renderSpecMarkdown(
    graph,
    spec.id,
    'Primary is :token{name="color/primary"}, gap :token{name="gap"}.\n'
  )
  const [text] = graph.getChildren(spec.id)
  expect(text.text).toBe('Primary is ● #3366FF, gap 8.')
  const bound = text.styleRuns.map((run) => [
    text.text.slice(run.start, run.start + run.length),
    run.style.boundVariables?.characters
  ])
  expect(bound).toEqual([
    ['●', primary.id],
    [' #3366FF', primary.id],
    ['8', gap.id]
  ])
})

test('typing around a token writes the token back, not its value', async () => {
  const { graph, spec } = tokenGraph()
  const markdown = 'Primary is :token{name="color/primary"}.\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  const [text] = graph.getChildren(spec.id)
  graph.updateNode(text.id, { text: `${text.text} Always.` })
  expect(await readSpecMarkdown(graph, spec)).toBe(
    'Primary is :token{name="color/primary"}. Always.\n'
  )
})

test('a token no variable answers to shows its name and is written back as it was', async () => {
  const { graph, spec } = tokenGraph()
  await renderSpecMarkdown(graph, spec.id, 'See :token{name="color/missing"}.\n')
  const [text] = graph.getChildren(spec.id)
  expect(text.text).toBe('See color/missing.')
  graph.updateNode(text.id, { text: `${text.text} Soon.` })
  expect(await readSpecMarkdown(graph, spec)).toBe('See :token{name="color/missing"}. Soon.\n')
})

test('a changed variable draws its tokens again, and the Markdown stays the same', async () => {
  const { graph, spec, primary } = tokenGraph()
  const markdown = 'Primary is :token{name="color/primary"}.\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  graph.willChangeVariable(primary.id)
  for (const mode of Object.keys(primary.valuesByMode))
    primary.valuesByMode[mode] = { r: 1, g: 0, b: 0, a: 1 }
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  expect(graph.getChildren(spec.id)[0].text).toBe('Primary is ● #FF0000.')
  expect(await readSpecMarkdown(graph, spec)).toBe(markdown)
  expect(await redrawSpecTokens(graph, [spec])).toEqual([])
})

test('a spec lists the variables its tokens show, each once', async () => {
  const { graph, spec, primary, gap } = tokenGraph()
  await renderSpecMarkdown(
    graph,
    spec.id,
    '# :token{name="gap"}\n\n:token{name="color/primary"} and :token{name="gap"}.\n'
  )
  expect(specTokenVariables(graph, spec)).toEqual([
    { id: gap.id, name: 'gap', text: '8', color: null },
    {
      id: primary.id,
      name: 'color/primary',
      text: '#3366FF',
      color: { r: 0.2, g: 0.4, b: 1, a: 1 }
    }
  ])
})

test('a tokens block draws its collection as a table by mode, and draws it again on a change', async () => {
  const { graph, spec, primary } = tokenGraph()
  const colors = graph.variableCollections.get(primary.collectionId)
  if (!colors) throw new Error('Missing collection')
  const dark = graph.createMode(colors.id, 'Dark')
  if (!dark) throw new Error('Missing mode')
  primary.valuesByMode[dark] = { r: 0, g: 0, b: 0, a: 1 }
  const markdown = '::tokens{collection="Colors"}\n::\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  const [table] = graph.getChildren(spec.id)
  const rows = () =>
    graph.getChildren(table.id).map((row) =>
      graph.getChildren(row.id).map(
        (cell) =>
          graph
            .getChildren(cell.id)
            .map((layer) => layer.type)
            .join('+') +
          ':' +
          (graph.getChildren(cell.id).find((layer) => layer.type === 'TEXT')?.text ?? '')
      )
    )
  expect(rows()).toEqual([
    ['TEXT:Colors', 'TEXT:Mode 1', 'TEXT:Dark'],
    ['TEXT:color/primary', 'RECTANGLE+TEXT:#3366FF', 'RECTANGLE+TEXT:#000000']
  ])
  graph.willChangeVariable(primary.id)
  primary.valuesByMode[dark] = { r: 1, g: 1, b: 1, a: 1 }
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  expect(rows()[1][2]).toBe('RECTANGLE+TEXT:#FFFFFF')
  expect(await redrawSpecTokens(graph, [spec])).toEqual([])
  expect(await readSpecMarkdown(graph, spec)).toBe(markdown)
})

test('a tokens block naming no collection shows its Markdown', async () => {
  const { graph, spec } = tokenGraph()
  await renderSpecMarkdown(graph, spec.id, '::tokens{collection="Nope"}\n::\n')
  expect(graph.getChildren(spec.id)[0].text).toBe('::tokens{collection="Nope"}\n::')
})

test('a spec bundle carries its Markdown, token values, tables, and instance images', async () => {
  const { graph, spec } = tokenGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Badge',
    x: 900,
    width: 40,
    height: 20
  })
  const markdown =
    'Primary is :token{name="color/primary"}.\n\n::tokens{collection="Colors"}\n::\n\n::instance{component="Badge"}\n::\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  const bundle = await exportSpecBundle(graph, spec, async () => Uint8Array.from([1, 2, 3]))
  expect(bundle).toEqual({
    format: SPEC_BUNDLE_FORMAT,
    markdown,
    tokens: { 'color/primary': { text: '#3366FF', color: '#3366FF' } },
    tables: {
      Colors: {
        name: 'Colors',
        modes: ['Mode 1'],
        rows: [{ name: 'color/primary', values: [{ text: '#3366FF', color: '#3366FF' }] }]
      }
    },
    instances: { [instanceKey({ component: 'Badge' })]: imageDataURL(Uint8Array.from([1, 2, 3])) }
  })
})

test('a spec bundle keys a token named __proto__ and an instance by its Markdown now', async () => {
  const { graph, spec } = tokenGraph()
  const colors = graph.getLiveCollections()[0]
  graph.createVariable('__proto__', 'FLOAT', colors.id, 4)
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Badge',
    x: 900,
    width: 40,
    height: 20
  })
  await renderSpecMarkdown(
    graph,
    spec.id,
    ':token{name="__proto__"}\n\n::instance{component="Badge"}\n::\n'
  )
  const instance = graph.getChildren(spec.id)[1]
  graph.updateNode(instance.id, { name: 'Renamed' })
  const bundle = await exportSpecBundle(graph, spec, async () => Uint8Array.from([1]))
  expect(Object.keys(bundle.tokens)).toEqual(['__proto__'])
  const [key] = Object.keys(bundle.instances)
  expect(bundle.markdown).toContain('Renamed')
  expect(key).toContain('Renamed')
})

test('adjacent tokens, typing inside a token, and a bold token are written back as they read', async () => {
  const { graph, spec } = tokenGraph()
  const markdown = 'Gap :token{name="gap"}:token{name="gap"} and **:token{name="gap"}**.\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  const [text] = graph.getChildren(spec.id)
  expect(text.text).toBe('Gap 88 and 8.')
  // A word typed at the end keeps every token, adjacent ones and the bold one alike.
  graph.updateNode(text.id, { text: `${text.text} Done.` })
  expect(await readSpecMarkdown(graph, spec)).toBe(
    'Gap :token{name="gap"}:token{name="gap"} and **:token{name="gap"}**. Done.\n'
  )
})

test('words typed inside a token are written after it, the token kept whole', async () => {
  const { graph, spec, primary } = tokenGraph()
  await renderSpecMarkdown(graph, spec.id, 'Use :token{name="color/primary"} now.\n')
  const [text] = graph.getChildren(spec.id)
  // `x` typed in the middle of `● #3366FF`, splitting its run in two around unbound characters.
  const at = text.text.indexOf('#33') + 3
  const bound = { boundVariables: { characters: primary.id } }
  graph.updateNode(text.id, {
    text: `${text.text.slice(0, at)}x${text.text.slice(at)}`,
    styleRuns: [
      { start: 4, length: at - 4, style: bound },
      { start: at + 1, length: text.text.length - at - ' now.'.length, style: bound }
    ]
  })
  expect(await readSpecMarkdown(graph, spec)).toBe('Use :token{name="color/primary"}x now.\n')
})

test('a token is written by ID when its name now finds another variable', async () => {
  const { graph, spec, primary } = tokenGraph()
  await renderSpecMarkdown(graph, spec.id, 'Use :token{name="color/primary"}.\n')
  const [text] = graph.getChildren(spec.id)
  graph.willChangeVariable(primary.id)
  primary.name = 'color/old'
  graph.createVariable(
    'color/old',
    'COLOR',
    graph.getLiveCollections()[1]?.id ?? primary.collectionId
  )
  graph.updateNode(text.id, { text: `${text.text} Now.` })
  expect(await readSpecMarkdown(graph, spec)).toBe(`Use :token{name="Colors/color/old"}. Now.\n`)
})

test('a tokens table draws once its collection appears, and as Markdown once it goes', async () => {
  const { graph, spec } = tokenGraph()
  const markdown = '::tokens{collection="Later"}\n::\n'
  await renderSpecMarkdown(graph, spec.id, markdown)
  expect(graph.getChildren(spec.id)[0].type).toBe('TEXT')
  const later = graph.createCollection('Later')
  graph.createVariable('size', 'FLOAT', later.id, 2)
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  expect(graph.getChildren(spec.id)[0].type).toBe('FRAME')
  graph.removeCollection(later.id)
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  expect(graph.getChildren(spec.id)[0]?.text).toBe('::tokens{collection="Later"}\n::')
  expect(await readSpecMarkdown(graph, spec)).toBe(markdown)
})

test('a token that drew nothing draws again once its variable has a value', async () => {
  const { graph, spec } = tokenGraph()
  const strings = graph.createCollection('Strings')
  const label = graph.createVariable('label', 'STRING', strings.id, '')
  await renderSpecMarkdown(graph, spec.id, 'Label: :token{name="label"}.\n')
  const [text] = graph.getChildren(spec.id)
  expect(text.text).toBe('Label: \u2060.')
  // Typed into, the block keeps the token that draws nothing.
  graph.updateNode(text.id, { text: `${text.text} Done.` })
  expect(await readSpecMarkdown(graph, spec)).toBe('Label: :token{name="label"}. Done.\n')
  graph.willChangeVariable(label.id)
  for (const mode of Object.keys(label.valuesByMode)) label.valuesByMode[mode] = 'Pay'
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  expect(graph.getChildren(spec.id)[0].text).toBe('Label: Pay.')
})

test('a tokens table draws again when only a swatch would change', async () => {
  const { graph, spec, primary } = tokenGraph()
  await renderSpecMarkdown(graph, spec.id, '::tokens{collection="Colors"}\n::\n')
  // The colour is replaced by text that reads the same, which draws no swatch.
  graph.removeVariable(primary.id)
  graph.createVariable('color/primary', 'STRING', primary.collectionId, '#3366FF')
  expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
  const [table] = graph.getChildren(spec.id)
  const swatches = [...graph.getAllNodes()].filter(
    (node) => node.type === 'RECTANGLE' && graph.isDescendant(node.id, table.id)
  )
  expect(swatches).toEqual([])
})
