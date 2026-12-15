import { afterEach, expect, test } from 'bun:test'

import { straightLineNetwork } from '#core-tests/helpers/text/path'

import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'
import { fontManager } from '#core/text/font/manager'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/** A component holding `pencil` on a path, and the copy of that text in an instance of it. */
async function lettering() {
  const font = expectDefined(await fontManager.fetchBundledFont('/InterVariable.ttf'), 'Inter')
  await fontManager.markLoaded('Inter', 'Regular', font)
  const editor = createEditor()
  editors.push(editor)
  const { graph } = editor
  const component = graph.createNode('COMPONENT', editor.state.currentPageId, {
    width: 400,
    height: 100
  })
  const main = graph.createNode('TEXT', component.id, {
    text: 'pencil',
    fontFamily: 'Inter',
    fontSize: 40,
    width: 400,
    height: 100,
    textPathBox: { x: 0, y: 0, width: 400, height: 100 },
    textPathData: {
      network: straightLineNetwork(),
      normalizedSize: { x: 400, y: 100 },
      tValue: 0,
      forward: true
    },
    derivedTextGlyphs: Array.from('pencil', (_, index) => ({
      commandsBlob: new Uint8Array(4),
      x: 50 + index * 20,
      y: 50,
      fontSize: 40,
      rotation: 0
    }))
  })
  const instance = expectDefined(
    graph.createInstance(component.id, editor.state.currentPageId),
    'instance'
  )
  const [copy] = graph.getChildren(instance.id)
  const letters = ({ id }: SceneNode) => {
    const { text, textPathData, derivedTextGlyphs } = getNodeOrThrow(graph, id)
    return { text, onPath: textPathData !== null, glyphs: derivedTextGlyphs?.map(({ x }) => x) }
  }
  return { editor, main, copy, letters }
}

test('an instance keeps its lettering on the path when its component’s words change', async () => {
  const { editor, main, copy, letters } = await lettering()
  const before = letters(copy)

  editor.updateNodeWithUndo(main.id, { text: 'pen' })
  editor.flushComponentSync()
  expect(letters(copy)).toMatchObject({ text: 'pen', onPath: true })
  expect(letters(copy)).toEqual(letters(main))

  editor.undo.undo()
  editor.flushComponentSync()
  expect(letters(copy)).toEqual(before)
})

test('an instance with words of its own keeps its letters', async () => {
  const { editor, main, copy, letters } = await lettering()
  editor.updateNodeWithUndo(copy.id, { text: 'own' })
  const own = letters(copy)
  editor.updateNodeWithUndo(main.id, { text: 'pen' })
  editor.flushComponentSync()
  expect(letters(copy)).toEqual(own)
})
