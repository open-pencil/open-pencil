import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { parseFrontmatter } from 'comark'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { readSpecMarkdown, redrawSpecTokens } from '@open-pencil/core/specs'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { isDesignSystemSpec } from '@open-pencil/scene-graph/specs'

import { OpenPencilAPI } from '#core/openpencil-api'

setDefaultTimeout(30_000)

const DESIGN = [
  '---',
  'name: Heritage',
  'colors:',
  '  primary: "#1A1C1E"',
  'rounded:',
  '  sm: 4px',
  '---',
  '',
  '## Overview',
  '',
  'Calm.',
  ''
].join('\n')

function variable(graph: SceneGraph, name: string) {
  const found = graph.getLiveVariables().find((entry) => entry.name === name)
  if (!found) throw new Error(`No variable ${name}`)
  return found
}

function defaultValue(graph: SceneGraph, name: string) {
  const found = variable(graph, name)
  const collection = graph.variableCollections.get(found.collectionId)
  return collection ? found.valuesByMode[collection.defaultModeId] : undefined
}

async function frontMatter(graph: SceneGraph, spec: SceneNode) {
  return parseFrontmatter(await readSpecMarkdown(graph, spec)).data
}

describe('a DESIGN.md spec without an editor', () => {
  async function designSpec(markdown = DESIGN, designSystem = true) {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec(markdown, { designSystem })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    return { graph, api, spec }
  }

  test('its front matter imports its tokens when it is placed', async () => {
    const { graph, spec } = await designSpec()
    expect(isDesignSystemSpec(spec)).toBe(true)
    expect(graph.getLiveCollections().map((collection) => collection.name)).toEqual(['Heritage'])
    expect(defaultValue(graph, 'rounded/sm')).toBe(4)
  })

  test('a spec not marked as one imports nothing', async () => {
    const { graph } = await designSpec(DESIGN, false)
    expect(graph.getLiveVariables()).toEqual([])
  })

  test('tokens edited in its Markdown update the variables they were written from', async () => {
    const { graph, api, spec } = await designSpec()
    await api.editSpecMarkdown(spec.id, 'sm: 4px', 'sm: 6px\n  lg: 12px')
    expect(defaultValue(graph, 'rounded/sm')).toBe(6)
    expect(defaultValue(graph, 'rounded/lg')).toBe(12)
    expect(graph.getLiveCollections()).toHaveLength(1)
  })

  test('a token edited for a variable of another collection updates that variable', async () => {
    const graph = new SceneGraph()
    const brand = graph.createCollection('Brand')
    graph.renameMode(brand.id, brand.defaultModeId, 'Light')
    graph.createVariable('Accent', 'COLOR', brand.id, { r: 1, g: 0, b: 0, a: 1 })
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const front = '---\nname: Heritage\ncolors:\n  Accent: "#0000FF"\n---\n\n# Brand\n'
    await api.createSpec(front, { designSystem: true })
    expect(graph.getLiveCollections().map((collection) => collection.name)).toEqual(['Brand'])
    expect(defaultValue(graph, 'Accent')).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  })

  test('a variable change is written into its front matter, which keeps its other keys', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const markdown = DESIGN.replace('name: Heritage', 'name: Heritage\ncomponents:\n  card: {}')
    const proxy = await api.createSpec(markdown, { designSystem: true })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    const sm = variable(graph, 'rounded/sm')
    sm.valuesByMode[Object.keys(sm.valuesByMode)[0]] = 10
    expect(await redrawSpecTokens(graph, [spec])).toEqual([spec])
    expect(await frontMatter(graph, spec)).toMatchObject({
      name: 'Heritage',
      rounded: { sm: '10px' },
      components: { card: {} }
    })
    expect(await redrawSpecTokens(graph, [spec])).toEqual([])
  })

  test('a section taken out of its front matter comes back, its variables left be', async () => {
    const { graph, api, spec } = await designSpec()
    await api.editSpecMarkdown(spec.id, 'rounded:\n  sm: 4px\n', '')
    expect(defaultValue(graph, 'rounded/sm')).toBe(4)
    expect(await frontMatter(graph, spec)).toMatchObject({ rounded: { sm: '4px' } })
  })

  test('an edit returns the Markdown as the sync left it', async () => {
    const { api, spec } = await designSpec()
    const markdown = await api.editSpecMarkdown(spec.id, 'sm: 4px', 'sm: 6')
    expect(markdown).toContain('sm: 6px')
  })

  test('tokens set or edited into a yaml block of its body are synced', async () => {
    const { graph, api, spec } = await designSpec()
    const block = (body: string) => ['```yaml', body, '```'].join('\n')
    await api.setSpecMarkdown(spec.id, `# Heritage\n\n${block('colors:\n  accent: "#FF0000"')}\n`)
    expect(defaultValue(graph, 'colors/accent')).toEqual({ r: 1, g: 0, b: 0, a: 1 })
    expect(await frontMatter(graph, spec)).toMatchObject({ colors: { accent: '#FF0000' } })
    await api.editSpecMarkdown(
      spec.id,
      '# Heritage',
      `# Heritage\n\n${block('rounded:\n  lg: 12px')}`
    )
    expect(defaultValue(graph, 'rounded/lg')).toBe(12)
    expect(await readSpecMarkdown(graph, spec)).not.toContain('```yaml')
  })

  test('a spec not marked as one keeps its front matter as written', async () => {
    const { graph, spec } = await designSpec(DESIGN, false)
    const collection = graph.createCollection('Colors')
    graph.createVariable('Red', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    expect(await redrawSpecTokens(graph, [spec])).toEqual([])
    expect(await readSpecMarkdown(graph, spec)).toBe(DESIGN)
  })
})

describe('a DESIGN.md spec’s front matter imported back', () => {
  test('a reference in the prose draws its value once the front matter makes its variable', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const markdown = '---\ncolors:\n  primary: "#000000"\n---\n\nInk is {colors.primary}.\n'
    const proxy = await api.createSpec(markdown, { designSystem: true })
    const [, text] = graph.getChildren(proxy.id)
    expect(text.text).toBe('Ink is ●\u2009#000000.')
  })

  test('an edit keeps the other variables’ code syntax and publishing', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec(DESIGN, { designSystem: true })
    const primary = variable(graph, 'colors/primary')
    primary.codeSyntax = { WEB: 'var(--ink)' }
    primary.hiddenFromPublishing = true
    await api.editSpecMarkdown(proxy.id, 'sm: 4px', 'sm: 6px')
    expect(variable(graph, 'colors/primary')).toMatchObject({
      codeSyntax: { WEB: 'var(--ink)' },
      hiddenFromPublishing: true
    })
  })

  test('a token goes back to its own collection where two share a name', async () => {
    const graph = new SceneGraph()
    const first = graph.createCollection('Brand')
    graph.createVariable('Accent', 'COLOR', first.id, { r: 1, g: 0, b: 0, a: 1 })
    const second = graph.createCollection('Brand')
    const gap = graph.createVariable('Gap', 'FLOAT', second.id, 8)
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec('', { designSystem: true })
    await api.editSpecMarkdown(proxy.id, 'Gap: 8px', 'Gap: 12px')
    expect(gap.valuesByMode[second.defaultModeId]).toBe(12)
    expect(graph.getLiveVariables()).toHaveLength(2)
  })

  test('a text style the edit leaves alone keeps its exact fields', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const markdown = DESIGN.replace(
      'rounded:',
      'typography:\n  body:\n    fontFamily: Inter\n    fontSize: 16px\nrounded:'
    )
    const proxy = await api.createSpec(markdown, { designSystem: true })
    const style = [...graph.getAllNodes()].find((node) => node.name === 'typography/body')
    if (!style) throw new Error('No style')
    graph.updateNode(style.id, { lineHeight: null })
    await redrawSpecTokens(graph, [graph.getNode(proxy.id) ?? style])
    await api.editSpecMarkdown(proxy.id, 'sm: 4px', 'sm: 6px')
    expect(graph.getNode(style.id)?.lineHeight).toBeNull()
  })
})

describe('a DESIGN.md spec’s entries the document cannot hold', () => {
  test('an easing the import skips stays in the front matter as the tokens are written', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const markdown = DESIGN.replace(
      'rounded:',
      'motion:\n  fast:\n    duration: 150ms\n    timingFunction: steps(4, end)\nrounded:'
    )
    const proxy = await api.createSpec(markdown, { designSystem: true })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    const sm = variable(graph, 'rounded/sm')
    sm.valuesByMode[Object.keys(sm.valuesByMode)[0]] = 8
    await redrawSpecTokens(graph, [spec])
    expect(await frontMatter(graph, spec)).toMatchObject({
      rounded: { sm: '8px' },
      motion: { fast: { duration: '150ms', timingFunction: 'steps(4, end)' } }
    })
  })

  test('a token whose variable was deleted leaves the front matter', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec(DESIGN, { designSystem: true })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    graph.removeVariable(variable(graph, 'rounded/sm').id)
    await redrawSpecTokens(graph, [spec])
    expect(await frontMatter(graph, spec)).not.toHaveProperty('rounded')
  })

  test('an alias typed to a token the edit leaves alone points at its variable', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Brand')
    const ink = graph.createVariable('Ink', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
    const accent = graph.createVariable('Accent', 'COLOR', collection.id, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec('', { designSystem: true })
    await api.editSpecMarkdown(proxy.id, "Accent: '#FF0000'", "Accent: '{colors.Ink}'")
    expect(accent.valuesByMode[collection.defaultModeId]).toEqual({ aliasId: ink.id })
  })

  test('an alias to a token two same-named collections hold points at the one shown', async () => {
    const graph = new SceneGraph()
    const first = graph.createCollection('Brand')
    const shown = graph.createVariable('Ink', 'COLOR', first.id, { r: 0, g: 0, b: 0, a: 1 })
    graph.createVariable('Accent', 'COLOR', first.id, { r: 1, g: 0, b: 0, a: 1 })
    const second = graph.createCollection('Brand')
    graph.createVariable('Ink', 'COLOR', second.id, { r: 0, g: 0, b: 1, a: 1 })
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec('', { designSystem: true })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    expect(await frontMatter(graph, spec)).toMatchObject({ colors: { Ink: '#000000' } })
    await api.editSpecMarkdown(proxy.id, "Accent: '#FF0000'", "Accent: '{colors.Ink}'")
    const accent = variable(graph, 'Accent')
    expect(accent.valuesByMode[first.defaultModeId]).toEqual({ aliasId: shown.id })
  })

  test('a token export skipped leaves the edit to the variable the front matter shows', async () => {
    const graph = new SceneGraph()
    const first = graph.createCollection('Brand')
    const gone = graph.createVariable('Gone', 'COLOR', first.id, { r: 0, g: 1, b: 0, a: 1 })
    const broken = graph.createVariable('Ink', 'COLOR', first.id, { aliasId: gone.id })
    const second = graph.createCollection('Brand')
    const shown = graph.createVariable('Ink', 'COLOR', second.id, { r: 0, g: 0, b: 1, a: 1 })
    graph.removeVariable(gone.id)
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec('', { designSystem: true })
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    expect(await frontMatter(graph, spec)).toMatchObject({ colors: { Ink: '#0000FF' } })
    await api.editSpecMarkdown(proxy.id, "Ink: '#0000FF'", "Ink: '#FF0000'")
    expect(shown.valuesByMode[second.defaultModeId]).toEqual({ r: 1, g: 0, b: 0, a: 1 })
    expect(broken.valuesByMode[first.defaultModeId]).toEqual({ aliasId: gone.id })
  })

  test('a formula the edit leaves alone stays a formula', async () => {
    const graph = new SceneGraph()
    const api = new OpenPencilAPI(new FigmaAPI(graph))
    const proxy = await api.createSpec(DESIGN.replace('  sm: 4px', '  sm: 4px\n  md: 8px'), {
      designSystem: true
    })
    const sm = variable(graph, 'rounded/sm')
    const md = variable(graph, 'rounded/md')
    const mode = Object.keys(md.valuesByMode)[0]
    md.valuesByMode[mode] = {
      expression: 'FORMULA',
      type: 'FLOAT',
      value: { operator: 'multiply', operands: [{ aliasId: sm.id }, 2] }
    }
    const spec = graph.getNode(proxy.id)
    if (!spec) throw new Error('No spec')
    await redrawSpecTokens(graph, [spec])
    await api.editSpecMarkdown(proxy.id, 'sm: 4px', 'sm: 6px')
    expect(defaultValue(graph, 'rounded/sm')).toBe(6)
    expect(md.valuesByMode[mode]).toMatchObject({ expression: 'FORMULA' })
  })
})

describe('a DESIGN.md spec in the editor', () => {
  const editors: ReturnType<typeof createEditor>[] = []
  afterEach(() => {
    for (const editor of editors.splice(0)) editor.dispose()
  })

  /** Lets the sync run: it waits for the burst of changes, then for Comark. */
  async function settle() {
    for (let turn = 0; turn < 6; turn++)
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
  }

  async function placed(designSystem: boolean) {
    const editor = createEditor()
    editors.push(editor)
    const pageId = editor.graph.getPages()[0].id
    const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, DESIGN, {
      name: 'DESIGN',
      designSystem
    })
    await settle()
    return { editor, spec }
  }

  test('placing one imports its tokens as an undo step of their own', async () => {
    const { editor } = await placed(true)
    expect(defaultValue(editor.graph, 'colors/primary')).toEqual({
      r: 0x1a / 255,
      g: 0x1c / 255,
      b: 0x1e / 255,
      a: 1
    })
    editor.undoAction()
    await settle()
    expect(editor.graph.getLiveVariables()).toEqual([])
  })

  test('editing a variable rewrites the front matter, outside the undo history', async () => {
    const { editor, spec } = await placed(true)
    const sm = variable(editor.graph, 'rounded/sm')
    const modeId = Object.keys(sm.valuesByMode)[0]
    editor.updateVariableValue(sm.id, modeId, 16)
    await settle()
    expect(await frontMatter(editor.graph, spec)).toMatchObject({ rounded: { sm: '16px' } })
  })

  test('tokens typed into the front matter on the canvas update the variables', async () => {
    const { editor, spec } = await placed(true)
    const [front] = editor.graph.getChildren(spec.id)
    editor.updateNodeWithUndo(front.id, { text: front.text.replace('sm: 4px', 'sm: 2px') })
    await settle()
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(2)
  })

  test('making a spec a DESIGN.md gives it front matter of the document’s tokens', async () => {
    const editor = createEditor()
    editors.push(editor)
    const pageId = editor.graph.getPages()[0].id
    const collection = editor.graph.createCollection('Colors')
    editor.graph.createVariable('Ink', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
    const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, '# Brand\n', {
      name: 'Brand'
    })
    await editor.setSpecDesignSystem(spec.id, true)
    await settle()
    const current = editor.graph.getNode(spec.id)
    if (!current) throw new Error('No spec')
    expect(isDesignSystemSpec(current)).toBe(true)
    expect(await frontMatter(editor.graph, current)).toEqual({
      version: 'alpha',
      name: 'Brand',
      colors: { Ink: '#000000' }
    })
  })

  async function placedFrom(
    markdown: string,
    setup?: (editor: ReturnType<typeof createEditor>) => void
  ) {
    const editor = createEditor()
    editors.push(editor)
    setup?.(editor)
    const pageId = editor.graph.getPages()[0].id
    const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, markdown, {
      name: 'DESIGN',
      designSystem: true
    })
    await settle()
    return { editor, spec }
  }

  test('a DESIGN.md with no front matter is given one of the document’s tokens', async () => {
    const { editor, spec } = await placedFrom('# Brand\n', (made) => {
      const collection = made.graph.createCollection('Colors')
      made.graph.createVariable('Ink', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
    })
    expect(await frontMatter(editor.graph, spec)).toMatchObject({ colors: { Ink: '#000000' } })
  })

  test('the other keys of a yaml block whose tokens move up go with them', async () => {
    const markdown =
      '# Brand\n\n```yaml\nname: Brand\ncolors:\n  a: "#000000"\ncomponents:\n  card: {}\n```\n'
    const { editor, spec } = await placedFrom(markdown)
    expect(editor.graph.getLiveCollections().map((collection) => collection.name)).toEqual([
      'Brand'
    ])
    expect(await frontMatter(editor.graph, spec)).toMatchObject({
      name: 'Brand',
      components: { card: {} }
    })
  })

  test('made a DESIGN.md, a spec that opens with a rule gets front matter and keeps the rule', async () => {
    const editor = createEditor()
    editors.push(editor)
    const pageId = editor.graph.getPages()[0].id
    const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, '---\n\n# Title\n')
    await editor.setSpecDesignSystem(spec.id, true)
    await settle()
    const markdown = await readSpecMarkdown(editor.graph, spec)
    expect(markdown.startsWith('---\nversion: alpha')).toBe(true)
    expect(parseFrontmatter(markdown).content.trim()).toBe('---\n\n# Title')
  })

  test('made a DESIGN.md, a spec’s yaml tokens move into its front matter and are imported', async () => {
    const editor = createEditor()
    editors.push(editor)
    const pageId = editor.graph.getPages()[0].id
    const markdown = '# Brand\n\n```yaml\ncolors:\n  primary: "#123456"\n```\n'
    const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, markdown)
    await editor.setSpecDesignSystem(spec.id, true)
    await settle()
    expect(defaultValue(editor.graph, 'colors/primary')).toEqual({
      r: 0x12 / 255,
      g: 0x34 / 255,
      b: 0x56 / 255,
      a: 1
    })
  })

  test('tokens typed while the front matter is edited are imported when the editing ends', async () => {
    const { editor, spec } = await placed(true)
    const [front] = editor.graph.getChildren(spec.id)
    editor.state.editingTextId = front.id
    editor.updateNodeWithUndo(front.id, { text: front.text.replace('sm: 4px', 'sm: 2px') })
    await settle()
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(4)
    editor.commitTextEdit()
    await settle()
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(2)
  })

  test('an undo right after a variable edit is not undone by the front matter it rewrote', async () => {
    const { editor, spec } = await placed(true)
    const [front] = editor.graph.getChildren(spec.id)
    // The undo lands just after the sync writes the new value into the front matter, before the
    // import that write queues can run.
    let undone = false
    const stop = editor.graph.observeNodeChanges({
      before: (node) => {
        if (node.id !== front.id || undone) return
        undone = true
        queueMicrotask(() => editor.undoAction())
      },
      created: () => undefined
    })
    const sm = variable(editor.graph, 'rounded/sm')
    editor.updateVariableValue(sm.id, Object.keys(sm.valuesByMode)[0], 16)
    await settle()
    await settle()
    stop()
    expect(undone).toBe(true)
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(4)
    expect(await frontMatter(editor.graph, spec)).toMatchObject({ rounded: { sm: '4px' } })
  })

  test('a token changed elsewhere while the front matter was typed into keeps its new value', async () => {
    const { editor, spec } = await placed(true)
    const [front] = editor.graph.getChildren(spec.id)
    editor.state.editingTextId = front.id
    editor.updateNodeWithUndo(front.id, { text: front.text.replace('sm: 4px', 'sm: 2px') })
    const primary = variable(editor.graph, 'colors/primary')
    const red = { r: 1, g: 0, b: 0, a: 1 }
    editor.updateVariableValue(primary.id, Object.keys(primary.valuesByMode)[0], red)
    await settle()
    editor.commitTextEdit()
    await settle()
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(2)
    expect(defaultValue(editor.graph, 'colors/primary')).toEqual(red)
    expect(await frontMatter(editor.graph, spec)).toMatchObject({
      colors: { primary: '#FF0000' },
      rounded: { sm: '2px' }
    })
  })

  test('the front matter typed back to a value the sync once wrote still counts as an edit', async () => {
    const { editor, spec } = await placed(true)
    const sm = variable(editor.graph, 'rounded/sm')
    editor.updateVariableValue(sm.id, Object.keys(sm.valuesByMode)[0], 16)
    await settle()
    const typed = async (from: string, to: string) => {
      const [front] = editor.graph.getChildren(spec.id)
      editor.updateNodeWithUndo(front.id, { text: front.text.replace(from, to) })
      await settle()
    }
    await typed('sm: 16px', 'sm: 2px')
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(2)
    await typed('sm: 2px', 'sm: 16px')
    expect(defaultValue(editor.graph, 'rounded/sm')).toBe(16)
  })

  test('front matter left alone while it was edited follows the tokens once the editing ends', async () => {
    const { editor, spec } = await placed(true)
    const [front] = editor.graph.getChildren(spec.id)
    editor.state.editingTextId = front.id
    const sm = variable(editor.graph, 'rounded/sm')
    editor.updateVariableValue(sm.id, Object.keys(sm.valuesByMode)[0], 16)
    await settle()
    expect(await frontMatter(editor.graph, spec)).toMatchObject({ rounded: { sm: '4px' } })
    editor.commitTextEdit()
    await settle()
    expect(await frontMatter(editor.graph, spec)).toMatchObject({ rounded: { sm: '16px' } })
  })
})
