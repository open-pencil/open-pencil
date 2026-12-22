import { afterEach, describe, expect, test } from 'bun:test'

import { SLIDE_ANIMATION } from '#core-tests/helpers/lottie'

import { createEditor, type Editor } from '@open-pencil/core'
import { isLottieModified, readLottie } from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { importLottie } from '#core/io/formats/lottie/import'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/** An editor with the slide animation placed, its frame, and a layer of it edited. */
async function editedAnimation() {
  const editor = createEditor()
  editors.push(editor)
  await editor.placeFiles([new File([JSON.stringify(SLIDE_ANIMATION)], 'slide.json')], 200, 100)
  const frame = expectDefined(editor.graph.getChildren(editor.state.currentPageId)[0])
  editor.graph.updateNode(frame.id, { x: 40, name: 'Moved' })
  const layer = expectDefined(editor.graph.getChildren(frame.id)[0])
  editor.updateNodeWithUndo(layer.id, { opacity: 0.25 }, 'Change opacity')
  return { editor, frame: expectDefined(editor.graph.getNode(frame.id)) }
}

describe('Lottie frames', () => {
  test('reset puts the layers back as the file has them, in place, as one undo step', async () => {
    const { editor, frame } = await editedAnimation()
    expect(isLottieModified(editor.graph, frame)).toBe(true)
    expect(editor.resetLottie(frame.id)).toBe(true)
    const reset = expectDefined(editor.graph.getNode(frame.id))
    expect(reset).toMatchObject({ x: 40, name: 'Moved', width: 100, height: 50 })
    expect(isLottieModified(editor.graph, reset)).toBe(false)
    expect(editor.graph.getChildren(frame.id)[0]?.opacity).toBe(1)
    expect(editor.undo.undoLabel).toBe('Reset animation')
    editor.undoAction()
    expect(editor.graph.getChildren(frame.id)[0]?.opacity).toBe(0.25)
  })

  test('reset keeps the layers where the file has them in a turned frame, and its look', async () => {
    const { editor, frame } = await editedAnimation()
    editor.graph.updateNode(frame.id, { rotation: 30, opacity: 0.5 })
    const before = editor.graph.getChildren(frame.id).map(({ x, y, rotation }) => [x, y, rotation])
    expect(editor.resetLottie(frame.id)).toBe(true)
    const reset = expectDefined(editor.graph.getNode(frame.id))
    // The frame stays turned where it was placed; how the file draws it comes back.
    expect(reset).toMatchObject({ rotation: 30, opacity: 1 })
    const after = editor.graph.getChildren(frame.id).map(({ x, y, rotation }) => [x, y, rotation])
    expect(after).toEqual(before)
    expect(isLottieModified(editor.graph, reset)).toBe(false)
  })

  test('reset keeps aside a main component put in the frame that an instance uses', async () => {
    const { editor, frame } = await editedAnimation()
    const main = editor.graph.createNode('COMPONENT', frame.id, { name: 'Pebble' })
    editor.graph.createInstance(main.id, editor.state.currentPageId)
    expect(editor.resetLottie(frame.id)).toBe(true)
    expect(editor.graph.getNode(frame.id)?.childIds).not.toContain(main.id)
    expect(editor.graph.getNode(main.id)?.deletedFrom.at(-1)).toBe(frame.id)
  })

  test('detach keeps the layers and drops the mark, as one undo step', async () => {
    const { editor, frame } = await editedAnimation()
    const layers = editor.graph.getChildren(frame.id).map((layer) => layer.id)
    editor.detachLottie(frame.id)
    const detached = expectDefined(editor.graph.getNode(frame.id))
    expect(readLottie(detached)).toBeNull()
    expect(editor.graph.getChildren(frame.id).map((layer) => layer.id)).toEqual(layers)
    expect(editor.resetLottie(frame.id)).toBe(false)
    editor.undoAction()
    expect(readLottie(expectDefined(editor.graph.getNode(frame.id)))).not.toBeNull()
  })

  test('detach in an instance stays when the component changes', () => {
    const editor = createEditor()
    editors.push(editor)
    const graph = editor.graph
    const pageId = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', pageId, {
      name: 'Badge',
      width: 100,
      height: 50
    })
    const { nodeId } = importLottie(graph, component.id, SLIDE_ANIMATION, {
      name: 'Slide',
      x: 0,
      y: 0
    })
    const instance = graph.createInstance(component.id, pageId)
    const copy = expectDefined(graph.getChildren(expectDefined(instance).id)[0])
    expect(readLottie(copy)).not.toBeNull()
    editor.detachLottie(copy.id)
    const layer = expectDefined(graph.getChildren(nodeId)[0])
    editor.updateNodeWithUndo(layer.id, { opacity: 0.5 }, 'Change opacity')
    graph.syncInstances(component.id)
    expect(readLottie(expectDefined(graph.getNode(copy.id)))).toBeNull()
    expect(readLottie(expectDefined(graph.getNode(nodeId)))).not.toBeNull()
  })
})
