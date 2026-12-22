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
  return { editor, component, main, instance, copy, letters }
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

test('an instance whose variable says something else takes none of its component’s letters', async () => {
  const { editor, main, instance, copy, letters } = await lettering()
  const { graph } = editor
  const { textPathData, derivedTextGlyphs } = structuredClone({
    textPathData: main.textPathData,
    derivedTextGlyphs: main.derivedTextGlyphs
  })
  const collection = graph.createCollection('Copy')
  const other = expectDefined(graph.createMode(collection.id, 'Other'), 'mode')
  const word = graph.createVariable('word', 'STRING', collection.id, 'pen')
  word.valuesByMode[other] = 'brush'
  editor.updateNodeWithUndo(instance.id, { variableModes: { [collection.id]: other } })
  editor.bindVariable(main.id, 'text', word.id)
  editor.flushComponentSync()

  graph.updateNode(main.id, { fontSize: 44, textPathData, derivedTextGlyphs })
  editor.flushComponentSync()
  expect(letters(main)).toMatchObject({ text: 'pen', onPath: true })
  expect(letters(copy)).toEqual({ text: 'brush', onPath: false, glyphs: undefined })
})

test('an instance draws its stroke from its letters, not from its component’s outlines', async () => {
  const { editor, main, copy } = await lettering()
  const { graph } = editor
  const outline = { windingRule: 'NONZERO' as const, commandsBlob: new Uint8Array([0]) }
  graph.updateNode(main.id, {
    text: 'pen',
    textPathData: main.textPathData,
    derivedTextGlyphs: main.derivedTextGlyphs?.slice(0, 3),
    strokeGeometry: [outline]
  })
  editor.flushComponentSync()

  const { text, derivedTextGlyphs, strokeGeometry } = getNodeOrThrow(graph, copy.id)
  expect([text, derivedTextGlyphs?.length, strokeGeometry]).toEqual(['pen', 3, []])
})

test('an instance in a face of its own takes none of its component’s letters', async () => {
  const { editor, main, copy, letters } = await lettering()
  editor.updateNodeWithUndo(copy.id, { fontStyle: 'Condensed Bold' })
  editor.updateNodeWithUndo(main.id, { text: 'pen' })
  editor.flushComponentSync()
  expect(letters(main)).toMatchObject({ text: 'pen', onPath: true })
  expect(letters(copy)).toEqual({ text: 'pen', onPath: false, glyphs: undefined })
})
