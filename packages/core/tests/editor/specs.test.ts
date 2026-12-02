import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { renderTree } from '@open-pencil/core/design-jsx'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { Component, ComponentSet, property, Text } from '@open-pencil/design-jsx'
import { generatedFrameOwner } from '@open-pencil/scene-graph/generated'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

/** Editors a test made, disposed after it so none stays subscribed to the shared font events. */
const editors: ReturnType<typeof createEditor>[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/** A spec in a new editor, its blocks drawn from `markdown`. */
async function setup(markdown: string) {
  const editor = createEditor()
  editors.push(editor)
  const pageId = editor.graph.getPages()[0].id
  const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, markdown)
  return { editor, spec }
}

/** What each block of the spec recorded, once Comark has written what was typed. */
async function recorded(editor: ReturnType<typeof createEditor>, specId: string) {
  // Comark writes on the next task; two turns let the write after it land.
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  }
  return editor.graph.getChildren(specId).map((layer) => readSpecBlock(layer)?.source)
}

describe('a spec block records the Markdown Comark writes from its text', () => {
  test('after its text changes, and back after an undo', async () => {
    const { editor, spec } = await setup('# Title\n\nOld words.\n')
    const paragraph = editor.graph.getChildren(spec.id)[1]
    editor.updateNodeWithUndo(paragraph.id, { text: 'New words.', styleRuns: [] }, 'Type')
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'New words.'])

    editor.undo.undo()
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'Old words.'])
    editor.undo.redo()
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'New words.'])
  })

  test('when another edit lands before Comark has written the first', async () => {
    const { editor, spec } = await setup('First.\n\nSecond.\n')
    const [first, second] = editor.graph.getChildren(spec.id)
    editor.updateNodeWithUndo(first.id, { text: 'First, typed.', styleRuns: [] }, 'Type')
    editor.updateNodeWithUndo(second.id, { text: 'Second, typed.', styleRuns: [] }, 'Type')
    editor.updateNodeWithUndo(first.id, { text: 'First, typed again.', styleRuns: [] }, 'Type')
    expect(await recorded(editor, spec.id)).toEqual(['First, typed again.', 'Second, typed.'])
  })

  test('recording takes no undo step of its own', async () => {
    const { editor, spec } = await setup('Old words.\n')
    const [paragraph] = editor.graph.getChildren(spec.id)
    editor.updateNodeWithUndo(paragraph.id, { text: 'New words.', styleRuns: [] }, 'Type')
    await recorded(editor, spec.id)
    expect(editor.undo.peekUndo()?.label).toBe('Type')
  })
})

/** A spec holding a Secondary button, in an editor that has the Button set. */
async function buttonSpec() {
  const editor = createEditor()
  editors.push(editor)
  await renderTree(
    editor.graph,
    ComponentSet({
      name: 'Button',
      children: ['Primary', 'Secondary'].map((variant) =>
        Component({
          name: `Variant=${variant}`,
          children: Text({ name: 'Label', text: property('Label', 'OK') })
        })
      )
    })
  )
  const pageId = editor.graph.getPages()[0].id
  const spec = await editor.placeSpecMarkdown(
    pageId,
    { x: 0, y: 400 },
    '# Pay\n\n::instance{component="Button" Variant="Secondary" Label="Back"}\n::\n'
  )
  const [, button] = editor.graph.getChildren(spec.id)
  return { editor, spec, button, label: editor.graph.getChildren(button.id)[0] }
}

describe("a spec's instance block is an instance as anywhere else", () => {
  test('its layers are its own, not sublayers the spec draws', async () => {
    const { editor, button, label } = await buttonSpec()
    expect(generatedFrameOwner(editor.graph, button)).toBeUndefined()
    expect(generatedFrameOwner(editor.graph, label)).toBeUndefined()
    editor.select([label.id])
    expect([...editor.state.selectedIds]).toEqual([label.id])
  })

  test('its property values and variant are written to its Markdown', async () => {
    const { editor, spec, button } = await buttonSpec()
    const definitions = editor.getInstanceComponentPropertyDefinitions(button.id)
    const label = definitions.find((definition) => definition.name === 'Label')
    const variant = definitions.find((definition) => definition.name === 'Variant')
    if (!label || !variant) throw new Error('The button has no Label or Variant')
    editor.setInstanceComponentProperty(button.id, label.id, 'Back to cart')
    editor.setInstanceComponentProperty(button.id, variant.id, 'Primary')
    expect(await recorded(editor, spec.id)).toEqual([
      '# Pay',
      '::instance{component="Button" Variant="Primary" Label="Back to cart"}\n::'
    ])
  })

  test('what it overrides is written in its props, and drawn again from them', async () => {
    const { editor, spec, label } = await buttonSpec()
    const red = { r: 1, g: 0, b: 0, a: 1 }
    editor.updateNodeWithUndo(
      label.id,
      { fills: [{ type: 'SOLID', color: red, opacity: 1, visible: true }] },
      'Fill'
    )
    const [, source] = await recorded(editor, spec.id)
    expect(source).toContain('overrides:')

    const markdown = await readSpecMarkdown(editor.graph, spec)
    await editor.setSpecMarkdown(spec.id, '')
    await editor.setSpecMarkdown(spec.id, markdown)
    const [, button] = editor.graph.getChildren(spec.id)
    expect(editor.graph.getChildren(button.id)[0].fills[0]).toMatchObject({ color: red })
  })
})

describe('a node block in the editor', () => {
  /** Waits out the pause a node block takes before copying a changed layer again. */
  const settled = () =>
    new Promise((resolve) => {
      setTimeout(resolve, 300)
    })

  test('copies the layer it names again as that layer changes, outside undo', async () => {
    const editor = createEditor()
    editors.push(editor)
    const page = editor.graph.getPages()[0].id
    const card = editor.graph.createNode('FRAME', page, {
      name: 'Card',
      x: 900,
      width: 200,
      height: 100
    })
    const fill = editor.graph.createNode('RECTANGLE', card.id, {
      name: 'Fill',
      width: 200,
      height: 40
    })
    const spec = await editor.placeSpecMarkdown(
      page,
      { x: 0, y: 0 },
      `::node{id="${card.id}"}\n::\n`
    )
    const embed = () => editor.graph.getChildren(spec.id)[0]
    const copied = () => editor.graph.getChildren(editor.graph.getChildren(embed().id)[0].id)

    editor.graph.updateNode(fill.id, { name: 'Banner' })
    editor.graph.createNode('ELLIPSE', card.id, { name: 'Dot', width: 10, height: 10 })
    await settled()
    expect(copied().map((layer) => layer.name)).toEqual(['Banner', 'Dot'])

    // Moving the card on its page leaves its copy as it was.
    const copy = editor.graph.getChildren(embed().id)[0].id
    editor.graph.updateNode(card.id, { x: 1200 })
    await settled()
    expect(editor.graph.getChildren(embed().id)[0].id).toBe(copy)
  })

  test('shows its Markdown once the layer it copies is deleted', async () => {
    const editor = createEditor()
    editors.push(editor)
    const page = editor.graph.getPages()[0].id
    const card = editor.graph.createNode('FRAME', page, {
      name: 'Card',
      x: 900,
      width: 200,
      height: 100
    })
    const spec = await editor.placeSpecMarkdown(
      page,
      { x: 0, y: 0 },
      `::node{id="${card.id}"}\n::\n`
    )
    editor.graph.deleteNode(card.id)
    await settled()
    const [embed] = editor.graph.getChildren(spec.id)
    const [shown] = editor.graph.getChildren(embed.id)
    expect(shown.type).toBe('TEXT')
    expect(shown.text).toContain('::node')
  })
})
