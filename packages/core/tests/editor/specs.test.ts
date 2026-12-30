import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, PlacementDestinationError } from '@open-pencil/core'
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

test('a placed spec fails when another edit removes its destination as blocks are queued', async () => {
  const editor = createEditor()
  editors.push(editor)
  const graph = editor.graph
  const frame = graph.createNode('FRAME', editor.state.currentPageId)
  const destination = editor.capturePlacementDestination(frame.id)
  const off = graph.onNodeEvents({
    created: (node) => {
      if (node.type === 'SPEC') graph.runOutsideEdits(() => graph.deleteNode(frame.id))
    }
  })
  try {
    await expect(
      editor.placeSpecMarkdown(destination, { x: 0, y: 0 }, '# Title', { name: 'Placed spec' })
    ).rejects.toBeInstanceOf(PlacementDestinationError)
    expect(graph.getNode(frame.id)).toBeUndefined()
    expect(editor.undo.canUndo).toBe(false)
  } finally {
    off()
  }
})

test.each([false, true])(
  'a refused spec placement keeps a destination moved while it drew (outside edit: %s)',
  async (outside) => {
    const editor = createEditor()
    editors.push(editor)
    const graph = editor.graph
    const first = editor.state.currentPageId
    const second = graph.addPage('Second').id
    const frame = graph.createNode('FRAME', first)
    const destination = editor.capturePlacementDestination(frame.id)
    const off = graph.onNodeEvents({
      created: (node) => {
        if (node.type !== 'TEXT' || graph.getNode(node.parentId ?? '')?.type !== 'SPEC') return
        const move = () => graph.reparentNode(frame.id, second)
        if (outside) graph.runOutsideEdits(move)
        else move()
      }
    })
    try {
      await expect(
        editor.placeSpecMarkdown(destination, { x: 0, y: 0 }, '# Title', { name: 'Placed spec' })
      ).rejects.toBeInstanceOf(PlacementDestinationError)
      expect(graph.getNode(frame.id)?.parentId).toBe(second)
      expect(graph.getChildren(frame.id)).toEqual([])
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      off()
    }
  }
)

test('a refused placement leaves a concurrent move as its own undo step', async () => {
  const editor = createEditor()
  editors.push(editor)
  const graph = editor.graph
  const first = editor.state.currentPageId
  const second = graph.addPage('Second').id
  const frame = graph.createNode('FRAME', first, { x: 15, y: 25 })
  const destination = editor.capturePlacementDestination(frame.id)
  const off = graph.onNodeEvents({
    created: (node) => {
      if (node.type !== 'TEXT' || graph.getNode(node.parentId ?? '')?.type !== 'SPEC') return
      graph.reparentNode(frame.id, second)
      editor.commitMoveWithReparent(new Map([[frame.id, { x: 15, y: 25, parentId: first }]]))
    }
  })
  try {
    await expect(
      editor.placeSpecMarkdown(destination, { x: 0, y: 0 }, '# Title')
    ).rejects.toBeInstanceOf(PlacementDestinationError)
    expect(graph.getNode(frame.id)?.parentId).toBe(second)
    expect(graph.getChildren(frame.id)).toEqual([])
    expect(editor.undo.peekUndo()?.label).toBe('Move')
    editor.undo.undo()
    expect(graph.getNode(frame.id)?.parentId).toBe(first)
    expect(graph.getChildren(frame.id)).toEqual([])
    editor.undo.redo()
    expect(graph.getNode(frame.id)?.parentId).toBe(second)
    expect(graph.getChildren(frame.id)).toEqual([])
  } finally {
    off()
  }
})

test.each([false, true])(
  'a placed spec leaves a layer moved into it while it drew to the document (refused: %s)',
  async (refused) => {
    const editor = createEditor()
    editors.push(editor)
    const graph = editor.graph
    const page = editor.state.currentPageId
    const other = graph.createNode('RECTANGLE', page)
    const frame = graph.createNode('FRAME', page)
    const destination = editor.capturePlacementDestination(frame.id)
    let specId = ''
    const off = graph.onNodeEvents({
      created: (node) => {
        if (node.type === 'SPEC') specId = node.id
        if (node.type !== 'TEXT' || node.parentId !== specId) return
        graph.runOutsideEdits(() => {
          graph.reparentNode(other.id, specId)
          if (refused) graph.reparentNode(frame.id, graph.addPage('Second').id)
        })
      }
    })
    const placing = editor.placeSpecMarkdown(destination, { x: 0, y: 0 }, '# Title')
    if (refused) await expect(placing).rejects.toBeInstanceOf(PlacementDestinationError)
    else {
      await placing
      expect(graph.getNode(other.id)?.parentId).toBe(specId)
      editor.undo.undo()
    }
    off()
    expect(graph.getNode(specId)).toBeUndefined()
    expect(graph.getNode(other.id)).toBeDefined()
  }
)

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

describe("a spec's Markdown set again and again", () => {
  test('is one undo step while its calls share a coalesce key, and one each without', async () => {
    const { editor, spec } = await setup('# Title\n')
    const markdown = () => readSpecMarkdown(editor.graph, spec)
    await editor.setSpecMarkdown(spec.id, '# Title\n\nOne\n', { coalesceKey: 'typing' })
    await editor.setSpecMarkdown(spec.id, '# Title\n\nOne two\n', { coalesceKey: 'typing' })
    editor.undoAction()
    expect(await markdown()).toBe('# Title\n')

    await editor.setSpecMarkdown(spec.id, '# Title\n\nOne\n')
    await editor.setSpecMarkdown(spec.id, '# Title\n\nOne two\n')
    editor.undoAction()
    expect(await markdown()).toBe('# Title\n\nOne\n')
  })
})
