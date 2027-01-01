import { afterEach, expect, test } from 'bun:test'

import { restoredTwin } from '#core-tests/helpers/history/storable'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'

const opened: Editor[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) {
    editor.dispose()
  }
})

const BY_OTHERS: [string, (graph: SceneGraph, mainId: string, pageId: string) => void, string[]][] =
  [
    ['left hidden', () => undefined, ['Use', 'Made']],
    [
      'whose edit raced the undo and cleared where it was',
      (graph, mainId) => graph.updateNode(mainId, { deletedFrom: [] }),
      ['Use', 'Made']
    ],
    [
      'brought back',
      (graph, mainId, pageId) => {
        graph.insertChildAt(mainId, pageId, 0)
        graph.updateNode(mainId, { deletedFrom: [] })
      },
      ['Made', 'Use']
    ],
    [
      'brought back and no longer used',
      (graph, mainId, pageId) => {
        graph.insertChildAt(mainId, pageId, 0)
        graph.updateNode(mainId, { deletedFrom: [] })
        graph.getInstances(mainId).forEach(({ id }) => graph.deleteNode(id))
      },
      ['Made']
    ],
    [
      'with its layer moved out',
      (graph, mainId, pageId) =>
        graph.reparentNode(expectDefined(graph.getChildren(mainId)[0], 'plate').id, pageId),
      ['Use', 'Plate', 'Made']
    ]
  ]

test.each(BY_OTHERS)(
  'a stored history redoes a component kept for an instance, %s',
  (_name, change, names) => {
    const editor = createEditor()
    opened.push(editor)
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const mainId = editor.recordEdit({ label: 'Make' }, () => {
      const main = graph.createNode('COMPONENT', pageId, { name: 'Made' })
      graph.createNode('RECTANGLE', main.id, { name: 'Plate' })
      return main.id
    })
    graph.runOutsideEdits(() => graph.createInstance(mainId, pageId, { name: 'Use' }))
    editor.undoAction()
    graph.runOutsideEdits(() => change(graph, mainId, pageId))
    const twin = restoredTwin(editor, structuredClone(editor.undo.stacks))
    opened.push(twin)
    twin.redoAction()
    const shown = twin.graph.getChildren(pageId).map(({ name }) => name)
    expect(shown.toSorted()).toEqual(names.toSorted())
    expect(getNodeOrThrow(twin.graph, mainId)).toMatchObject({
      parentId: pageId,
      deletedFrom: []
    })
    expect(twin.undo.canRedo).toBe(false)
  }
)
