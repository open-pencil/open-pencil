import { afterEach, expect, test } from 'bun:test'

import { effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

import { usePageListPages } from '#vue/primitives/PageList/pages'

let editor: Editor
let stop: (() => void) | undefined

afterEach(() => {
  stop?.()
  editor.dispose()
})

function mountPages() {
  const graph = new SceneGraph()
  editor = createEditor({
    graph,
    state: shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  })
  const scope = effectScope()
  const pages = scope.run(() => usePageListPages(editor))
  if (!pages) throw new Error('Expected the pages')
  stop = () => scope.stop()
  return { pages, pageId: editor.state.currentPageId }
}

test('edits inside a page and selection changes leave the page list as it was', () => {
  const { pages, pageId } = mountPages()
  const rect = editor.graph.createNode('RECTANGLE', pageId, { name: 'Box' })
  editor.state.sceneVersion++
  const before = pages.value
  editor.updateNodeWithUndo(rect.id, { x: 40 }, 'Move')
  editor.graph.createNode('RECTANGLE', pageId, { name: 'Another' })
  editor.state.sceneVersion++
  editor.select([rect.id])
  expect(pages.value).toBe(before)
})

test('the page list follows added, renamed, moved, deleted, and emptied pages', () => {
  const { pages, pageId } = mountPages()
  const names = () => pages.value.map((page) => page.name)
  const added = editor.graph.addPage('Second')
  editor.state.sceneVersion++
  expect(names()).toEqual(['Page 1', 'Second'])

  editor.renamePage(added.id, '---')
  expect(names()).toEqual(['Page 1', '---'])

  editor.movePage(added.id, 0)
  expect(names()).toEqual(['---', 'Page 1'])

  // A page named like a divider is one only while it is empty.
  const before = pages.value
  const rect = editor.graph.createNode('RECTANGLE', added.id)
  editor.state.sceneVersion++
  expect(pages.value).not.toBe(before)
  editor.graph.deleteNode(rect.id)
  editor.state.sceneVersion++

  editor.deletePage(added.id)
  expect(pages.value.map((page) => page.id)).toEqual([pageId])
})
