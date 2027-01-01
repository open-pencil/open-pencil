import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile, populateFigPage } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

beforeAll(initCodec)

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

/**
 * Parts holds a Button with an Icon instance inside and a Size set, both in a frame; Uses, a page
 * the file loads only when opened, has an instance of Button and one of the set's first variant.
 */
async function openFirstPage(): Promise<Editor> {
  const graph = new SceneGraph()
  const [parts] = graph.getPages()
  graph.updateNode(parts.id, { name: 'Parts' })
  const addComponent = (parentId: string, name: string, text: string) => {
    const component = graph.createNode('COMPONENT', parentId, { name })
    graph.createNode('TEXT', component.id, { name: 'Label', text })
    return component
  }
  const icon = addComponent(parts.id, 'Icon', 'icon')
  const frame = graph.createNode('FRAME', parts.id, { name: 'Frame', width: 400, height: 400 })
  const button = addComponent(frame.id, 'Button', 'button')
  graph.createInstance(icon.id, button.id, { name: 'Nested' })
  const set = graph.createNode('COMPONENT_SET', frame.id, { name: 'Set' })
  const small = addComponent(set.id, 'Size=Small', 'small')
  addComponent(set.id, 'Size=Large', 'large')
  addComponent(parts.id, 'Unused', 'unused')
  graph.addPage('Empty')
  const uses = graph.addPage('Uses')
  graph.createInstance(button.id, uses.id, { name: 'Use button' })
  graph.createInstance(small.id, uses.id, { name: 'Use small' })
  const opened = await parseFigFile(await exportFigFile(graph), { populate: 'first-page' })
  const editor = createEditor({ graph: opened, skipInitialGraphSetup: true })
  editor.subscribeToGraph()
  editors.push(editor)
  return editor
}

function layers(graph: SceneGraph, name: string): SceneNode[] {
  return [...graph.getAllNodes()].filter((node) => node.name === name)
}

const layer = (graph: SceneGraph, name: string) => expectDefined(layers(graph, name)[0], name)

const labelsIn = (graph: SceneGraph, id: string): string[] =>
  graph
    .getChildren(id)
    .flatMap((child) => (child.name === 'Label' ? [child.text] : labelsIn(graph, child.id)))

function editLabels(editor: Editor): void {
  for (const label of layers(editor.graph, 'Label')) {
    if (!label.id.startsWith('I')) {
      editor.updateNodeWithUndo(label.id, { text: `${label.text}, edited` }, 'Edit text')
    }
  }
  editor.flushComponentSync()
}

const pageNamed = (graph: SceneGraph, name: string) =>
  expectDefined(
    graph.getPages().find((page) => page.name === name),
    name
  ).id

async function reopened(graph: SceneGraph): Promise<SceneGraph> {
  const saved = await parseFigFile(await exportFigFile(graph), { populate: 'all' })
  for (const page of saved.getPages(true)) {
    populateFigPage(saved, page.id)
  }
  return saved
}

type Step = (editor: Editor) => unknown

const undo: Step = (editor) => editor.undo.undo()
const redo: Step = (editor) => editor.undo.redo()
const save: Step = (editor) => exportFigFile(editor.graph)
const open =
  (name: string): Step =>
  (editor) =>
    editor.switchPage(pageNamed(editor.graph, name))
const remove =
  (name: string): Step =>
  (editor) => {
    editor.select([layer(editor.graph, name).id])
    editor.deleteSelected()
  }

const DELETES: Array<[string, Step]> = [
  ['a component', remove('Button')],
  ['the component nested in it', remove('Icon')],
  ['a used variant', remove('Size=Small')],
  ['a variant beside the used one', remove('Size=Large')],
  ['a whole set', remove('Set')],
  ['the frame around them', remove('Frame')],
  ['their page', (editor) => editor.deletePage(pageNamed(editor.graph, 'Parts'))]
]

/** A page's layers by name, with the text of labels, each below its parent. */
const outline = (graph: SceneGraph, id: string): unknown[] =>
  graph.getChildren(id).map((node) => [node.name, node.text, ...outline(graph, node.id)])

describe.each(DELETES)(
  '%s, edited and deleted before the page using it loads',
  (_, deleteParts) => {
    test.each<[string, Step[]]>([
      ['a save', []],
      ['the page loads, a save', [open('Uses')]],
      ['another page loads, undo', [open('Empty'), undo]],
      ['the page loads, undo', [open('Uses'), undo]],
      ['a save, undo', [save, undo]],
      ['undo, redo, the page loads, undo', [undo, redo, open('Uses'), undo]]
    ])('keeps its edits: %s', async (_order, steps) => {
      const editor = await openFirstPage()
      editLabels(editor)
      const parts = pageNamed(editor.graph, 'Parts')
      const edited = outline(editor.graph, parts)
      await deleteParts(editor)
      for (const step of steps) {
        await step(editor)
      }

      const file = await reopened(editor.graph)
      expect(labelsIn(file, pageNamed(file, 'Uses'))).toEqual([
        'button, edited',
        'icon, edited',
        'small, edited'
      ])
      expect(layers(file, 'Button')).toHaveLength(1)
      if (steps.includes(undo)) {
        expect(outline(editor.graph, parts)).toEqual(edited)
        expect(outline(file, pageNamed(file, 'Parts'))).toEqual(edited)
      }
    })
  }
)

test('a whole save keeps the edits of a component deleted before the page using it loads', async () => {
  const editor = await openFirstPage()
  editLabels(editor)
  remove('Button')(editor)
  releaseFigArchive(editor.graph)
  const file = await reopened(editor.graph)
  expect(labelsIn(file, pageNamed(file, 'Uses')).slice(0, 2)).toEqual([
    'button, edited',
    'icon, edited'
  ])
})

test('a deleted component keeps its edits once its step has left the history', async () => {
  const editor = await openFirstPage()
  editLabels(editor)
  remove('Button')(editor)
  editor.undo.clear()
  await editor.switchPage(pageNamed(editor.graph, 'Uses'))
  expect(labelsIn(editor.graph, layer(editor.graph, 'Use button').id)).toEqual([
    'button, edited',
    'icon, edited'
  ])
})

test('a component no page uses is deleted for good', async () => {
  const editor = await openFirstPage()
  const { id } = layer(editor.graph, 'Unused')
  remove('Unused')(editor)
  expect(editor.graph.getNode(id)).toBeUndefined()
})
