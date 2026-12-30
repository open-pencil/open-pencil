import { describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

function withEditor(run: (editor: Editor) => void): void {
  const editor = createEditor()
  try {
    run(editor)
  } finally {
    editor.dispose()
  }
}

function detachThroughScript(editor: Editor, nodeId: string): void {
  editor.recordEdit({ label: 'Script' }, () => {
    expectDefined(new FigmaAPI(editor.graph).getNodeById(nodeId)).detachInstance()
  })
}

/** A layer as undo and redo must bring it back; null once a detach has given it a new id. */
function layerState(editor: Editor, id: string) {
  const node = editor.graph.getNode(id)
  if (!node) return null
  return {
    type: node.type,
    componentId: node.componentId,
    children: [...node.childIds],
    overridden: [...node.instanceOverrides.layers.keys()],
    indexed: editor.graph.getInstances(node.componentId ?? '').some((each) => each.id === id)
  }
}

function cardWithOverriddenTag(editor: Editor) {
  const { graph } = editor
  const page = editor.state.currentPageId
  const tag = graph.createNode('COMPONENT', page, { name: 'Tag' })
  graph.createNode('TEXT', tag.id, { name: 'Label', text: 'Tag' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const nested = expectDefined(graph.createInstance(tag.id, card.id))
  const [nestedLabel] = graph.getChildren(nested.id)
  graph.updateNode(nestedLabel.id, { text: 'Changed' })
  recordInstanceOverride(graph, nestedLabel.id, ['text'])
  const instance = expectDefined(graph.createInstance(card.id, page))
  const [tagCopy] = graph.getChildren(instance.id)
  editor.undo.clear()
  return { instance, tagCopy }
}

function expectRoundTrip(editor: Editor, ids: string[], detach: () => void): void {
  const before = ids.map((id) => layerState(editor, id))
  detach()
  const after = ids.map((id) => layerState(editor, id))
  expect(after).not.toEqual(before)

  editor.undoAction()
  expect(ids.map((id) => layerState(editor, id))).toEqual(before)
  editor.redoAction()
  expect(ids.map((id) => layerState(editor, id))).toEqual(after)
  editor.undoAction()
  expect(ids.map((id) => layerState(editor, id))).toEqual(before)
}

describe('detachInstance through the plugin API', () => {
  test('records one undo step that turns the frame back into the instance', () => {
    withEditor((editor) => {
      const page = editor.state.currentPageId
      const component = editor.graph.createNode('COMPONENT', page, { width: 10, height: 10 })
      editor.graph.createNode('RECTANGLE', component.id, { width: 4, height: 4 })
      const instance = expectDefined(editor.graph.createInstance(component.id, page, { x: 100 }))
      editor.undo.clear()

      expectRoundTrip(editor, [instance.id], () => {
        detachThroughScript(editor, instance.id)
        expect(editor.undo.stacks.undo).toHaveLength(1)
      })
    })
  })

  test('undoes the detach of an instance holding one, with the overrides the held one had', () => {
    withEditor((editor) => {
      const { instance, tagCopy } = cardWithOverriddenTag(editor)

      expectRoundTrip(editor, [instance.id, tagCopy.id], () =>
        detachThroughScript(editor, instance.id)
      )
    })
  })

  test('undoes the detach of an instance held by another', () => {
    withEditor((editor) => {
      const { instance, tagCopy } = cardWithOverriddenTag(editor)

      expectRoundTrip(editor, [instance.id, tagCopy.id], () =>
        detachThroughScript(editor, tagCopy.id)
      )
    })
  })
})
