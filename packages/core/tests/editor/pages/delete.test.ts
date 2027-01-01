import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor, ReadOnlyDocumentError } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function openEditor(options?: Parameters<typeof createEditor>[0]) {
  const editor = createEditor(options)
  editors.push(editor)
  return editor
}

const pageNames = (editor: Editor) => editor.graph.getPages().map((page) => page.name)
const layerNames = (editor: Editor, pageId: string) =>
  editor.graph.getChildren(pageId).map((node) => node.name)

/** Three pages, the first on screen, with a frame and a label in it on the second. */
function threePages() {
  const graph = new SceneGraph()
  const first = expectDefined(graph.getPages()[0], 'first page')
  graph.updateNode(first.id, { name: 'First' })
  const second = graph.addPage('Second')
  const frame = graph.createNode('FRAME', second.id, { name: 'Card' })
  graph.createNode('TEXT', frame.id, { name: 'Label', text: 'Go' })
  graph.addPage('Third')
  const editor = openEditor({ graph, skipInitialGraphSetup: true })
  return { editor, graph, first, second, frame }
}

/** The same pages opened from a file, which has not loaded the layers of the second one yet. */
async function openedThreePages() {
  const bytes = await exportFigFile(threePages().graph)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  const editor = openEditor({ graph, skipInitialGraphSetup: true })
  const second = expectDefined(
    graph.getPages().find((page) => page.name === 'Second'),
    'second page'
  )
  expect(editor.isPagePending(second.id)).toBe(true)
  return { editor, graph, second }
}

describe('deleting a page', () => {
  test('is one undo step that brings the page back in its place with its layers', () => {
    const { editor, second, frame } = threePages()
    editor.deletePage(second.id)
    expect(pageNames(editor)).toEqual(['First', 'Third'])

    editor.undo.undo()
    expect(pageNames(editor)).toEqual(['First', 'Second', 'Third'])
    expect(layerNames(editor, second.id)).toEqual(['Card'])
    expect(layerNames(editor, frame.id)).toEqual(['Label'])
    expect(editor.undo.canUndo).toBe(false)

    editor.undo.redo()
    expect(pageNames(editor)).toEqual(['First', 'Third'])
  })

  test('keeps what is selected on the page on screen, and so does undoing it', () => {
    const { editor, graph, first, second } = threePages()
    const shape = graph.createNode('RECTANGLE', first.id, { name: 'Shape' })
    editor.select([shape.id])
    editor.deletePage(second.id)
    expect([...editor.state.selectedIds]).toEqual([shape.id])
    editor.undo.undo()
    expect([...editor.state.selectedIds]).toEqual([shape.id])
  })

  test('opens a page that exists when redo takes away the one on screen', async () => {
    const { editor, second } = threePages()
    await editor.switchPage(second.id)
    editor.deletePage(second.id)
    editor.undo.undo()
    await editor.switchPage(second.id)
    expect(editor.state.currentPageId).toBe(second.id)

    editor.undo.redo()
    await Bun.sleep(0)
    expect(pageNames(editor)).toEqual(['First', 'Third'])
    expect(editor.graph.getNode(editor.state.currentPageId)?.type).toBe('CANVAS')
  })

  test('puts a main component kept for its instances back on the page', () => {
    const { editor, graph, first, second } = threePages()
    const button = graph.createNode('COMPONENT', second.id, { name: 'Button' })
    const instance = expectDefined(graph.createInstance(button.id, first.id), 'instance')
    editor.deletePage(second.id)
    expect(graph.pageOf(button.id)).not.toBe(second.id)

    editor.undo.undo()
    expect(getNodeOrThrow(graph, button.id).parentId).toBe(second.id)
    expect(getNodeOrThrow(graph, instance.id).componentId).toBe(button.id)
  })

  test('leaves no step when it is the only page', () => {
    const editor = openEditor()
    editor.deletePage(editor.state.currentPageId)
    expect(editor.graph.getPages()).toHaveLength(1)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('a page still loading stays when the document becomes read-only', async () => {
    const { editor, second } = await openedThreePages()
    const deletion = editor.deletePage(second.id)
    editor.setReadOnly(true)
    expect(deletion).rejects.toBeInstanceOf(ReadOnlyDocumentError)
    await deletion.catch(() => undefined)
    expect(pageNames(editor)).toEqual(['First', 'Second', 'Third'])
  })

  test('a page still loading is deleted in a step apart from an edit open by then', async () => {
    const { editor, graph, second } = await openedThreePages()
    const shape = graph.createNode('RECTANGLE', editor.state.currentPageId, { name: 'Shape' })
    const deletion = editor.deletePage(second.id)
    editor.undo.beginBatch('Move')
    editor.updateNodeWithUndo(shape.id, { x: 40 }, 'Move')
    await deletion
    editor.undo.commitBatch()
    expect(pageNames(editor)).toEqual(['First', 'Third'])

    editor.undo.undo()
    expect(getNodeOrThrow(graph, shape.id).x).toBe(0)
    expect(pageNames(editor)).toEqual(['First', 'Third'])
    editor.undo.undo()
    expect(pageNames(editor)).toEqual(['First', 'Second', 'Third'])
  })

  test('a page brought back stays when a second delete was waiting for it to load', async () => {
    const { editor, second } = await openedThreePages()
    const stop = editor.onEditorEvent('history:changed', (change) => {
      if (change !== 'record') return
      stop()
      editor.undo.undo()
    })
    await Promise.all([editor.deletePage(second.id), editor.deletePage(second.id)])
    expect(pageNames(editor)).toEqual(['First', 'Second', 'Third'])
  })

  test('a page of an opened file never shown keeps its layers after undo', async () => {
    const { editor, graph, second } = await openedThreePages()
    await editor.deletePage(second.id)
    expect(pageNames(editor)).toEqual(['First', 'Third'])
    editor.undo.undo()
    expect(pageNames(editor)).toEqual(['First', 'Second', 'Third'])

    const saved = await parseFigFile((await exportFigFile(graph)).slice().buffer, {
      populate: 'all'
    })
    const savedSecond = saved.getPages().find((page) => page.name === 'Second')
    expect(saved.getChildren(savedSecond?.id ?? '').map((node) => node.name)).toEqual(['Card'])

    await editor.switchPage(second.id)
    expect(layerNames(editor, second.id)).toEqual(['Card'])

    // Redo takes the layers with the page, though it was opened in between, and undo returns them.
    await editor.switchPage(expectDefined(graph.getPages()[0], 'first page').id)
    editor.undo.redo()
    expect(layerNames(editor, graph.rootId)).toEqual(['First', 'Third'])
    editor.undo.undo()
    expect(layerNames(editor, second.id)).toEqual(['Card'])
  })
})
