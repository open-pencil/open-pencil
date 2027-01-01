import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { slideRows } from '@open-pencil/scene-graph/slides'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'
import { createDocumentGraph } from '#core/editor/document-settings'

const opened: Editor[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

function open(): Editor {
  const editor = createEditor()
  opened.push(editor)
  return editor
}

describe('undo leaves what someone else changed since', () => {
  test('a document plugin data entry written after a compression change', () => {
    const editor = open()
    const { graph } = editor
    editor.setFigCompression('smallest')
    const other = { pluginId: 'peer', key: 'note', value: 'kept' }
    graph.runOutsideEdits(() => {
      const root = expectDefined(graph.getNode(graph.rootId))
      graph.updateNode(graph.rootId, { pluginData: [...root.pluginData, other] })
    })
    editor.undoAction()
    expect(editor.figCompression()).toBe('fast')
    expect(graph.getNode(graph.rootId)?.pluginData).toContainEqual(other)
  })

  test("another mode's value of a variable whose value was edited", () => {
    const editor = open()
    const { graph } = editor
    const collection = graph.createCollection('Sizes')
    const dark = expectDefined(graph.createMode(collection.id, 'Dark'))
    const light = collection.defaultModeId
    const size = graph.createVariable('Size', 'FLOAT', collection.id, 0)
    const setValue = (modeId: string, value: number) => {
      graph.willChangeVariable(size.id)
      size.valuesByMode = { ...size.valuesByMode, [modeId]: value }
    }
    setValue(dark, 0)
    editor.undo.clear()
    editor.updateVariableValue(size.id, light, 1)
    graph.runOutsideEdits(() => setValue(dark, 1))
    editor.undoAction()
    expect(graph.variables.get(size.id)?.valuesByMode).toEqual({ [light]: 0, [dark]: 1 })
  })

  test('a library enabled after another was', () => {
    const editor = open()
    const { graph } = editor
    const binding = (libraryId: string) => ({ libraryId, revisionId: 'r1', enabled: true })
    editor.recordEdit({ label: 'Enable library' }, () =>
      editor.updateEnabledLibraries((bindings) => bindings.set('first', binding('first')))
    )
    graph.runOutsideEdits(() => graph.enabledLibraries.set('second', binding('second')))
    editor.undoAction()
    expect([...graph.enabledLibraries.keys()]).toEqual(['second'])
  })

  test('a layer moved to another parent after a reorder of its old one', () => {
    const editor = open()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const parent = graph.createNode('FRAME', pageId)
    const [a, b, c] = ['A', 'B', 'C'].map((name) =>
      graph.createNode('RECTANGLE', parent.id, { name })
    )
    const other = graph.createNode('FRAME', pageId)
    editor.recordEdit({ label: 'Reorder' }, () => graph.insertChildAt(a.id, parent.id, 2))
    graph.runOutsideEdits(() => graph.reparentNode(b.id, other.id))
    editor.undoAction()
    expect(graph.getNode(parent.id)?.childIds).toEqual([a.id, c.id])
    expect(graph.getNode(b.id)?.parentId).toBe(other.id)
  })
})

describe('the history stays consistent', () => {
  test('a step that cannot be replayed stays where it was', () => {
    const editor = open()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const made = editor.recordEdit({ label: 'Make' }, () => graph.createNode('RECTANGLE', pageId))
    editor.undoAction()
    // Someone else's layer took the id meanwhile.
    graph.createNodeWithId(made.id, 'ELLIPSE', pageId)
    expect(() => editor.redoAction()).toThrow('Layer id collision')
    expect(editor.undo.redoLabel).toBe('Make')
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a page is not taken for the layer a step made because it has its id', () => {
    const editor = open()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const made = editor.recordEdit({ label: 'Make' }, () => graph.createNode('RECTANGLE', pageId))
    editor.undoAction()
    graph.createNodeWithId(made.id, 'CANVAS', graph.rootId, { name: 'Other' })
    expect(() => editor.redoAction()).toThrow('Layer id collision')
    expect(graph.getPages().map(({ id }) => id)).toEqual([pageId, made.id])
  })

  test('a component is not taken for the one a step made because it has its id', () => {
    const editor = open()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const made = editor.recordEdit({ label: 'Make' }, () => {
      const main = graph.createNode('COMPONENT', pageId, { name: 'Made' })
      graph.createNode('RECTANGLE', main.id, { name: 'Plate' })
      return main
    })
    editor.undoAction()
    graph.createNodeWithId(made.id, 'COMPONENT', pageId, { name: 'Other' })
    expect(() => editor.redoAction()).toThrow('Layer id collision')
    expect(graph.getNode(made.id)).toMatchObject({ name: 'Other', childIds: [] })
    expect(editor.undo.redoLabel).toBe('Make')
  })

  test('a nested edit that fails is rolled back, though the outer edit goes on', () => {
    const editor = open()
    const { graph } = editor
    const layer = graph.createNode('RECTANGLE', editor.state.currentPageId)
    editor.recordEdit({ label: 'Outer' }, () => {
      graph.updateNode(layer.id, { name: 'Outer' })
      // The outer edit continues without the inner one.
      expect(() =>
        editor.recordEdit({ label: 'Inner' }, () => {
          graph.updateNode(layer.id, { opacity: 0.5 })
          throw new Error('failed')
        })
      ).toThrow('failed')
    })
    expect(graph.getNode(layer.id)).toMatchObject({ name: 'Outer', opacity: 1 })
    expect(editor.undo.stacks.undo).toHaveLength(1)
  })

  test('an edit that ends after its document was replaced records nothing in the new one', async () => {
    const editor = open()
    const layer = editor.graph.createNode('RECTANGLE', editor.state.currentPageId)
    let finish: () => void = () => undefined
    const edit = editor.recordEditAsync({ label: 'Agent' }, async () => {
      editor.graph.updateNode(layer.id, { opacity: 0.5 })
      await new Promise<void>((resolve) => {
        finish = resolve
      })
    })
    editor.replaceGraph(new SceneGraph())
    finish()
    await edit
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a slide move that leaves the deck as it was records no step', () => {
    const editor = open()
    editor.replaceGraph(createDocumentGraph('slides', 'light'))
    const first = expectDefined(slideRows(editor.graph, editor.state.currentPageId)[0]?.[0]?.id)
    const second = expectDefined(editor.addSlide(first))
    editor.undo.clear()
    // Right after the slide it already follows: the move reaches the deck edit and changes nothing.
    editor.moveSlides([second], { type: 'beside', slideId: first, side: 'after' })
    expect(editor.undo.canUndo).toBe(false)
  })

  test('moving a guide within its own page keeps one guide', () => {
    const editor = open()
    const pageId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(pageId, 'x', 10))
    expect(editor.transferGuide(pageId, pageId, guideId, 50)).toBe(true)
    expect(editor.graph.getNode(pageId)?.guides).toEqual([
      expect.objectContaining({ id: guideId, position: 50 })
    ])
  })
})
