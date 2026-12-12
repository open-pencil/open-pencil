import { describe, expect, test } from 'bun:test'

import {
  createSpecNode,
  exportSpecBundle,
  readSpecMarkdown,
  redrawSpecTokens,
  renderSpecMarkdown
} from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'
import { withDesignSystem } from '@open-pencil/scene-graph/specs'

const MARKDOWN = 'Ink is {colors.primary}, accent {colors.Brand.Accent}, missing {colors.none}.\n'

/** A spec of `MARKDOWN` beside two colours, one named as DESIGN.md names it and one not. */
async function referenceSpec(designSystem: boolean) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Heritage')
  const primary = graph.createVariable('colors/primary', 'COLOR', collection.id, {
    r: 0,
    g: 0.5,
    b: 1,
    a: 1
  })
  graph.createVariable('Brand/Accent', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  const spec = createSpecNode(graph, graph.getPages()[0].id)
  if (designSystem) graph.updateNode(spec.id, { pluginData: withDesignSystem(spec, true) })
  await renderSpecMarkdown(graph, spec.id, MARKDOWN)
  const [text] = graph.getChildren(spec.id)
  return { graph, spec, text, primary }
}

/** The spec's Markdown once its words are typed into, which Comark writes from its text. */
async function typedMarkdown(designSystem: boolean) {
  const { graph, spec, text } = await referenceSpec(designSystem)
  graph.updateNode(text.id, { text: text.text.replace('Ink', 'Pen') })
  return readSpecMarkdown(graph, spec)
}

describe('token references in a spec', () => {
  test('a reference shows its variable’s value, by path or by the path after a section', async () => {
    const { text } = await referenceSpec(true)
    expect(text.text).toBe('Ink is ●\u2009#0080FF, accent ●\u2009#FF0000, missing {colors.none}.')
  })

  test('a DESIGN.md spec writes its tokens back as references', async () => {
    expect(await typedMarkdown(true)).toBe(
      'Pen is {colors.primary}, accent :token{name="Brand/Accent"}, missing {colors.none}.\n'
    )
  })

  test('another spec writes them as tokens, and a reference nothing answers to as written', async () => {
    expect(await typedMarkdown(false)).toBe(
      'Pen is :token{name="colors/primary"}, accent :token{name="Brand/Accent"}, missing {colors.none}.\n'
    )
  })

  test('a reference draws again when its variable changes', async () => {
    const { graph, spec, primary } = await referenceSpec(true)
    primary.valuesByMode[Object.keys(primary.valuesByMode)[0]] = { r: 0, g: 0, b: 0, a: 1 }
    expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
    expect(graph.getChildren(spec.id)[0].text).toStartWith('Ink is ●\u2009#000000')
  })

  test('a path several variables share names none, even where a shorter name would answer', async () => {
    const graph = new SceneGraph()
    const a = graph.createCollection('A')
    const b = graph.createCollection('B')
    graph.createVariable('colors/primary', 'COLOR', a.id, { r: 1, g: 0, b: 0, a: 1 })
    graph.createVariable('colors/primary', 'COLOR', b.id, { r: 0, g: 1, b: 0, a: 1 })
    graph.createVariable('primary', 'COLOR', a.id, { r: 0, g: 0, b: 1, a: 1 })
    const spec = createSpecNode(graph, graph.getPages()[0].id)
    await renderSpecMarkdown(graph, spec.id, 'Ink is {colors.primary}.\n')
    expect(graph.getChildren(spec.id)[0].text).toBe('Ink is {colors.primary}.')
  })

  test('a typography reference stays as written beside a variable of its name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Heritage')
    graph.createVariable('body', 'FLOAT', collection.id, 16)
    const spec = createSpecNode(graph, graph.getPages()[0].id)
    await renderSpecMarkdown(graph, spec.id, 'Text is {typography.body}.\n')
    expect(graph.getChildren(spec.id)[0].text).toBe('Text is {typography.body}.')
  })

  test('a DESIGN.md spec keeps a token by name where its path would name several', async () => {
    const graph = new SceneGraph()
    const a = graph.createCollection('A')
    const b = graph.createCollection('B')
    graph.createVariable('colors/primary', 'COLOR', a.id, { r: 1, g: 0, b: 0, a: 1 })
    graph.createVariable('colors/primary', 'COLOR', b.id, { r: 0, g: 1, b: 0, a: 1 })
    const spec = createSpecNode(graph, graph.getPages()[0].id)
    graph.updateNode(spec.id, { pluginData: withDesignSystem(spec, true) })
    await renderSpecMarkdown(graph, spec.id, 'Ink is :token{name="A/colors/primary"}.\n')
    const [text] = graph.getChildren(spec.id)
    graph.updateNode(text.id, { text: text.text.replace('Ink', 'Pen') })
    expect(await readSpecMarkdown(graph, spec)).toBe('Pen is :token{name="A/colors/primary"}.\n')
  })

  test('a spec bundle writes references as tokens with their values', async () => {
    const { graph, spec } = await referenceSpec(true)
    const bundle = await exportSpecBundle(graph, spec, async () => null)
    expect(bundle.markdown).toBe(
      'Ink is :token{name="colors/primary"}, accent :token{name="Brand/Accent"}, missing {colors.none}.\n'
    )
    expect(Object.keys(bundle.tokens).sort()).toEqual(['Brand/Accent', 'colors/primary'])
  })

  test('a spec bundle keeps the link definitions a block it rewrites carried', async () => {
    const { graph, spec } = await referenceSpec(true)
    await renderSpecMarkdown(
      graph,
      spec.id,
      'Ink is {colors.primary}.\n\n[guide]: /docs\n\nSee [guide].\n'
    )
    const bundle = await exportSpecBundle(graph, spec, async () => null)
    expect(bundle.markdown).toContain('[guide]: /docs')
    expect(bundle.markdown).toContain('Ink is :token{name="colors/primary"}.')
  })

  test('a spec bundle keeps an element with a ref attribute that is no token', async () => {
    const { graph, spec } = await referenceSpec(true)
    await renderSpecMarkdown(graph, spec.id, '[Guide](/docs){ref="guide"} and {colors.primary}.\n')
    const bundle = await exportSpecBundle(graph, spec, async () => null)
    expect(bundle.markdown).toContain('[Guide](/docs)')
    expect(bundle.markdown).not.toContain('{guide}')
  })
})
