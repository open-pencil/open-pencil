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
  return openSaved(graph)
}

async function openSaved(graph: SceneGraph): Promise<Editor> {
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

/** A page read on this thread, then a whole save, leave the page with the file's styles loaded. */
async function loadInternalPage(editor: Editor): Promise<void> {
  populateFigPage(editor.graph, pageNamed(editor.graph, 'Empty'))
  releaseFigArchive(editor.graph)
  await exportFigFile(editor.graph)
}

const paintWith = (sourceNodeId: string): Partial<SceneNode> => ({
  fills: [
    {
      type: 'PATTERN',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      sourceNodeId,
      patternSpacing: { x: 0, y: 0 },
      patternTileType: 'RECTANGULAR',
      horizontalAlignment: 'START',
      verticalAlignment: 'START'
    }
  ]
})

/** Ways a layer names a component without an instance of it. */
const MENTIONS: Array<[string, (graph: SceneGraph, componentId: string) => Partial<SceneNode>]> = [
  ['a pattern', (_graph, componentId) => paintWith(componentId)],
  [
    'a style painting a pattern',
    (graph, componentId) => {
      const style = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
        name: 'Tiles',
        sharedStyleType: 'FILL',
        internalOnly: true,
        ...paintWith(componentId)
      })
      style.source.id = '1:900'
      return { fillStyleId: '1:900' }
    }
  ],
  [
    'an interaction changing to it',
    (_graph, targetId) => ({
      interactions: [
        {
          id: '5:1',
          trigger: { type: 'ON_HOVER' },
          actions: [{ type: 'LINK', navigation: 'CHANGE_TO', targetId, transition: null }]
        }
      ]
    })
  ]
]

test.each(MENTIONS)(
  'a deleted component keeps its edits when the page using it by %s loads',
  async (_, mention) => {
    const graph = new SceneGraph()
    const [parts] = graph.getPages()
    const { id } = graph.createNode('COMPONENT', parts.id, { name: 'Tile', width: 100 })
    graph.addPage('Empty')
    const uses = graph.addPage('Uses')
    graph.createNode('RECTANGLE', uses.id, { name: 'Layer', ...mention(graph, id) })
    const editor = await openSaved(graph)
    const tile = layer(editor.graph, 'Tile').id
    editor.updateNodeWithUndo(tile, { width: 200 }, 'Resize')
    await loadInternalPage(editor)
    remove('Tile')(editor)
    await editor.switchPage(pageNamed(editor.graph, 'Uses'))
    expect(layers(editor.graph, 'Tile').map(({ id, width }) => [id, width])).toEqual([[tile, 200]])
    editor.undo.undo()
    expect(layers(editor.graph, 'Tile').map(({ id, width }) => [id, width])).toEqual([[tile, 200]])
  }
)

test('a deleted variant is not offered as one the file still has to build', async () => {
  const graph = new SceneGraph()
  const [parts] = graph.getPages()
  const set = graph.createNode('COMPONENT_SET', parts.id, {
    name: 'Set',
    componentPropertyDefinitions: [
      { id: 'prop:size', name: 'Size', type: 'VARIANT', defaultValue: 'Small' }
    ]
  })
  const [small] = ['Small', 'Large'].map((size) =>
    graph.createNode('COMPONENT', set.id, {
      name: `Size=${size}`,
      componentPropertyValues: { Size: size }
    })
  )
  graph.createInstance(small.id, parts.id, { name: 'Use small' })
  graph.addPage('Empty')
  const editor = await openSaved(graph)
  const instance = layer(editor.graph, 'Use small').id
  const offered = () => editor.getVariantOptionAvailability(instance, 'Size')
  expect(offered().map(({ value }) => value)).toEqual(['Small', 'Large'])
  remove('Size=Large')(editor)
  expect(offered()).toEqual([{ value: 'Small', available: true }])
  expect(editor.switchInstanceVariant(instance, 'Size', 'Large').kind).toBe('unavailable')
  await editor.switchPage(pageNamed(editor.graph, 'Empty'))
  expect(offered()).toEqual([{ value: 'Small', available: true }])
})

/**
 * Parts holds a Card frame with a Tile component inside, which has a Mark, and a Plain layer; the
 * `named` one of them is the source of a pattern on Uses, a page not loaded yet.
 */
async function openWithPatternOf(named: string, tileIsVariant = false): Promise<Editor> {
  const graph = new SceneGraph()
  const [parts] = graph.getPages()
  const card = graph.createNode(tileIsVariant ? 'COMPONENT_SET' : 'COMPONENT', parts.id, {
    name: 'Card'
  })
  const tile = graph.createNode('COMPONENT', card.id, { name: 'Tile' })
  const frame = graph.createNode('FRAME', tile.id, { name: 'Frame' })
  graph.createNode('RECTANGLE', frame.id, { name: 'Mark', width: 100 })
  graph.createNode('RECTANGLE', parts.id, { name: 'Plain', width: 100 })
  const uses = graph.addPage('Uses')
  graph.createNode('RECTANGLE', uses.id, {
    name: 'Layer',
    ...paintWith(layer(graph, named).id)
  })
  return openSaved(graph)
}

describe('a pattern on a page not loaded yet names a layer inside a component', () => {
  test.each<[string, boolean, string, string]>([
    ['the component', false, 'Tile', 'Tile'],
    ['a component around its component, which goes', false, 'Card', 'Tile'],
    ['the set its variant is in', true, 'Card', 'Card']
  ])('deleting %s keeps the layer with its edits', async (_, isVariant, deleted, kept) => {
    const editor = await openWithPatternOf('Mark', isVariant)
    const mark = layer(editor.graph, 'Mark').id
    editor.updateNodeWithUndo(mark, { width: 200 }, 'Resize')
    remove(deleted)(editor)
    await editor.switchPage(pageNamed(editor.graph, 'Uses'))
    expect(editor.graph.getNode(mark)?.width).toBe(200)
    const internal = expectDefined(editor.graph.getPages(true).find((page) => page.internalOnly))
    expect(editor.graph.getChildren(internal.id).map(({ name }) => name)).toEqual([kept])
    editor.undo.undo()
    expect(layers(editor.graph, 'Mark').map(({ id, width }) => [id, width])).toEqual([[mark, 200]])
  })

  test('deleting a component the layer was moved into keeps it', async () => {
    const editor = await openWithPatternOf('Plain')
    const plain = layer(editor.graph, 'Plain').id
    editor.graph.reparentNode(plain, layer(editor.graph, 'Tile').id)
    remove('Tile')(editor)
    expect(editor.graph.getNode(plain)).toBeDefined()
  })

  test.each<[string, Step]>([
    ['deleted', remove('Mark')],
    [
      'moved out',
      ({ graph }) => graph.reparentNode(layer(graph, 'Mark').id, pageNamed(graph, 'Page 1'))
    ]
  ])('deleting the component after the layer was %s deletes it for good', async (_, step) => {
    const editor = await openWithPatternOf('Mark')
    const tile = layer(editor.graph, 'Tile').id
    await step(editor)
    remove('Tile')(editor)
    expect(editor.graph.getNode(tile)).toBeUndefined()
  })
})
