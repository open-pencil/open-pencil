import { afterEach, expect, test } from 'bun:test'

import { createEditorWithRenderer } from '#core-tests/helpers/flatten'
import { disposeEditors, openEditor } from '#core-tests/helpers/open-editor'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { boundEndpoint } from '@open-pencil/scene-graph/connectors'
import { instanceLayerId, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { interactionTargetIds, type Interaction } from '@open-pencil/scene-graph/interactions'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

afterEach(disposeEditors)

/** A Button component with a label on the first page, and an instance of it on a second. */
function buttonAndInstance() {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', x: 40, y: 60 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Go' })
  const screens = graph.addPage('Screens')
  const instance = graph.createInstance(button.id, screens.id, { name: 'Use' })
  if (!instance) throw new Error('Missing instance')
  return { editor, graph, page, button, instance }
}

function pageOf(graph: SceneGraph, id: string): string | undefined {
  let node = graph.getNode(id)
  while (node?.parentId && node.parentId !== graph.rootId) node = graph.getNode(node.parentId)
  return node?.id
}

const internalPage = (graph: SceneGraph) =>
  graph.getPages(true).find((page) => page.internalOnly)?.id

test('deleting a used main component keeps it on the internal page, as Figma does', () => {
  const { editor, graph, page, button, instance } = buttonAndInstance()
  editor.select([button.id])
  editor.deleteSelected()
  const kept = getNodeOrThrow(graph, button.id)
  expect(pageOf(graph, kept.id)).toBe(internalPage(graph))
  expect(kept.deletedFrom).toEqual([page])
  expect([kept.x, kept.y]).toEqual([40, 60])
  expect(graph.getChildren(page)).toEqual([])
  expect(getNodeOrThrow(graph, instance.id).componentId).toBe(button.id)

  editor.undo.undo()
  expect(getNodeOrThrow(graph, button.id).parentId).toBe(page)
  expect(getNodeOrThrow(graph, button.id).deletedFrom).toEqual([])
  expect(graph.getChildren(button.id).map((node) => node.text)).toEqual(['Go'])

  editor.undo.redo()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
})

test('a deleted frame keeps the used component set inside it whole', () => {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const frame = graph.createNode('FRAME', page, { name: 'Panel' })
  const set = graph.createNode('COMPONENT_SET', frame.id, { name: 'Chip' })
  const small = graph.createNode('COMPONENT', set.id, { name: 'Size=Small' })
  const large = graph.createNode('COMPONENT', set.id, { name: 'Size=Large' })
  graph.createInstance(large.id, page, { name: 'Use' })
  editor.select([frame.id])
  editor.deleteSelected()
  expect(graph.getNode(frame.id)).toBeUndefined()
  const kept = getNodeOrThrow(graph, set.id)
  expect(pageOf(graph, kept.id)).toBe(internalPage(graph))
  expect(kept.deletedFrom).toEqual([page, frame.id])
  expect(graph.getChildren(set.id).map((node) => node.id)).toEqual([small.id, large.id])
})

test('a component only the deleted layers use is deleted with them', () => {
  const editor = openEditor()
  const { graph } = editor
  const frame = graph.createNode('FRAME', editor.state.currentPageId, { name: 'Holder' })
  const lonely = graph.createNode('COMPONENT', frame.id, { name: 'Lonely' })
  graph.createInstance(lonely.id, frame.id, { name: 'Inside' })
  editor.select([frame.id])
  editor.deleteSelected()
  expect(graph.getNode(lonely.id)).toBeUndefined()
  expect(internalPage(graph)).toBeUndefined()
})

test('the plugin API keeps a used main component when it is removed', () => {
  const { graph, button, instance } = buttonAndInstance()
  const figma = new FigmaAPI(graph)
  figma.getNodeById(button.id)?.remove()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
  expect(figma.getNodeById(instance.id)?.type).toBe('INSTANCE')
})

test('a kept main component removed again keeps where it was first deleted from', () => {
  const { graph, page, button } = buttonAndInstance()
  const figma = new FigmaAPI(graph)
  figma.getNodeById(button.id)?.remove()
  figma.getNodeById(button.id)?.remove()
  expect(pageOf(graph, button.id)).toBe(internalPage(graph))
  expect(getNodeOrThrow(graph, button.id).deletedFrom).toEqual([page])
})

/** Connectors from the Button to a layer that stays and to one deleted with it. */
function connected() {
  const setup = buttonAndInstance()
  const { graph, page, button } = setup
  const stays = graph.createNode('RECTANGLE', page, { name: 'Stays' })
  const goes = graph.createNode('RECTANGLE', page, { name: 'Goes' })
  const link = (to: string) =>
    graph.createNode('CONNECTOR', page, {
      connectorStart: boundEndpoint(button.id),
      connectorEnd: boundEndpoint(to)
    }).id
  return { ...setup, goes, toStays: link(stays.id), toGoes: link(goes.id) }
}

test('a kept main component keeps its connectors to layers that stay', () => {
  const { editor, graph, button, goes, toStays, toGoes } = connected()
  editor.select([button.id, goes.id])
  editor.deleteSelected()
  expect(graph.getNode(toStays)).toBeDefined()
  expect(graph.getNode(toGoes)).toBeUndefined()
})

test('the plugin API keeps the connectors of a main component it keeps', () => {
  const { graph, button, toStays } = connected()
  new FigmaAPI(graph).getNodeById(button.id)?.remove()
  expect(graph.getNode(toStays)).toBeDefined()
})

/** Two used components, one inside a shelf, and a used variant of a set, their instances apart. */
async function componentsToFlatten() {
  const { editor, renderer } = await createEditorWithRenderer()
  const { graph } = editor
  const page = editor.state.currentPageId
  const screens = graph.addPage('Screens').id
  const component = (parentId: string, name: string) => {
    const main = graph.createNode('COMPONENT', parentId, { name, width: 40, height: 20 })
    graph.createNode('RECTANGLE', main.id, { name: 'Dot', width: 10, height: 10 })
    return main.id
  }
  const pebble = component(page, 'Pebble')
  const shelf = graph.createNode('FRAME', page, { name: 'Shelf', width: 80, height: 40 }).id
  const cork = component(shelf, 'Cork')
  const plain = graph.createNode('RECTANGLE', page, { name: 'Plain', x: 50, width: 10 }).id
  const latch = graph.createNode('COMPONENT_SET', page, { name: 'Latch' }).id
  component(latch, 'State=Open')
  const shut = component(latch, 'State=Shut')
  const place = (mainId: string, parentId: string) => {
    const instance = graph.createInstance(mainId, parentId)
    if (!instance) {
      throw new Error('Missing instance')
    }
    return instance.id
  }
  const uses = {
    pebble: [place(pebble, page), place(pebble, screens)],
    cork: [place(cork, screens)],
    shut: [place(shut, page), place(shut, screens)]
  }
  return { editor, graph, renderer, page, ids: { pebble, shelf, cork, plain, latch, shut }, uses }
}

type FlattenScene = Awaited<ReturnType<typeof componentsToFlatten>>

function flattenSelection({ editor }: FlattenScene, ids: string[]) {
  editor.select(ids)
  expect(editor.flattenSelected()).toBeString()
}

const REMOVALS: {
  name: string
  main: keyof FlattenScene['uses']
  from: (scene: FlattenScene) => string
  remove: (scene: FlattenScene) => unknown
}[] = [
  {
    name: 'flattening a component',
    main: 'pebble',
    from: ({ page }) => page,
    remove: (scene) => flattenSelection(scene, [scene.ids.pebble])
  },
  {
    name: 'flattening a frame that holds a component',
    main: 'cork',
    from: ({ ids }) => ids.shelf,
    remove: (scene) => flattenSelection(scene, [scene.ids.shelf])
  },
  {
    name: 'flattening a component with other layers',
    main: 'pebble',
    from: ({ page }) => page,
    remove: (scene) => flattenSelection(scene, [scene.ids.plain, scene.ids.pebble])
  },
  {
    name: 'removing a variant',
    main: 'shut',
    from: ({ ids }) => ids.latch,
    remove: ({ editor, ids }) => expect(editor.removeVariant(ids.shut)).toBe(true)
  }
]

test.each(REMOVALS)('$name keeps the main component its instances use', async (removal) => {
  const scene = await componentsToFlatten()
  const { editor, graph } = scene
  const mainId = scene.ids[removal.main]
  const expectKept = () => {
    expect(getNodeOrThrow(graph, mainId).parentId).toBe(internalPage(graph) ?? 'no internal page')
    expect(getNodeOrThrow(graph, mainId).deletedFrom.at(-1)).toBe(removal.from(scene))
    for (const id of scene.uses[removal.main]) {
      expect(getNodeOrThrow(graph, id).componentId).toBe(mainId)
      expect(graph.getChildren(id).map((node) => node.name)).toEqual(['Dot'])
    }
  }
  removal.remove(scene)
  expectKept()
  for (let round = 0; round < 2; round++) {
    editor.undo.undo()
    expect(getNodeOrThrow(graph, mainId).parentId).toBe(removal.from(scene))
    expect(getNodeOrThrow(graph, mainId).deletedFrom).toEqual([])
    editor.undo.redo()
    expectKept()
  }
})

const linkTo = (id: string, targetId: string): Interaction => ({
  id,
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId, transition: null }]
})

test.each(REMOVALS)(
  '$name keeps the interactions its instances show and claim',
  async (removal) => {
    const scene = await componentsToFlatten()
    const { editor, graph, ids, page } = scene
    const mainId = scene.ids[removal.main]
    const dot = graph.getChildren(mainId)[0]
    const [instanceId] = scene.uses[removal.main]
    const copyId = instanceLayerId(instanceId, [dot.id])
    const target = graph.createNode('FRAME', page, { name: 'Harbor' }).id
    graph.updateNode(mainId, { interactions: [linkTo('90:1', mainId)] })
    graph.updateNode(dot.id, { interactions: [linkTo('90:2', target), linkTo('90:3', dot.id)] })
    graph.syncInstances(mainId)
    graph.updateNode(copyId, { interactions: [linkTo('90:2', ids.latch), linkTo('90:3', dot.id)] })
    recordInstanceOverride(graph, copyId, ['interactions'])
    const targets = (id: string) => interactionTargetIds(getNodeOrThrow(graph, id).interactions)
    const expectLinks = () => {
      expect([mainId, instanceId, dot.id, copyId].map(targets)).toEqual([
        [mainId],
        [mainId],
        [target, dot.id],
        [ids.latch, dot.id]
      ])
    }
    expectLinks()
    removal.remove(scene)
    expectLinks()
    editor.undo.undo()
    expectLinks()
    editor.undo.redo()
    graph.updateNode(dot.id, { interactions: [linkTo('90:2', target)] })
    graph.syncInstances(mainId)
    expect(targets(copyId)).toEqual([ids.latch])
  }
)

test('flattening a component deletes it when the selection holds its only instance', async () => {
  const { editor } = await createEditorWithRenderer()
  const { graph } = editor
  const page = editor.state.currentPageId
  const main = graph.createNode('COMPONENT', page, { name: 'Lonely', width: 20, height: 20 })
  graph.createNode('RECTANGLE', main.id, { width: 10, height: 10 })
  const instance = graph.createInstance(main.id, page, { x: 40 })
  if (!instance) {
    throw new Error('Missing instance')
  }
  editor.select([main.id, instance.id])
  editor.flattenSelected()
  expect(graph.getNode(main.id)).toBeUndefined()
  expect(internalPage(graph)).toBeUndefined()
})

test('outlining a boolean keeps the used main component inside it', async () => {
  const { editor, graph, page, ids, uses } = await componentsToFlatten()
  editor.select([ids.plain, ids.pebble])
  editor.booleanOperationSelected('UNION')
  const boolean = getNodeOrThrow(graph, ids.pebble).parentId ?? 'no parent'
  expect(getNodeOrThrow(graph, boolean).type).toBe('BOOLEAN_OPERATION')
  graph.updateNode(boolean, {
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  editor.outlineStrokeSelected()
  expect(graph.getNode(boolean)).toBeUndefined()
  expect(getNodeOrThrow(graph, ids.pebble).deletedFrom).toEqual([page, boolean])
  expect(graph.getChildren(uses.pebble[0]).map((node) => node.name)).toEqual(['Dot'])
})

test('the plugin API keeps a used main component when it is flattened', async () => {
  const { graph, renderer, page, ids, uses } = await componentsToFlatten()
  const figma = new FigmaAPI(graph)
  figma.setRenderer(renderer)
  const pebble = figma.getNodeById(ids.pebble)
  const shelf = figma.getNodeById(ids.shelf)
  if (!pebble || !shelf) {
    throw new Error('Missing layers')
  }
  const vector = figma.flatten([pebble, shelf])
  expect(getNodeOrThrow(graph, vector.id).parentId).toBe(page)
  expect(graph.getNode(ids.shelf)).toBeUndefined()
  expect(getNodeOrThrow(graph, ids.pebble).deletedFrom).toEqual([page])
  expect(getNodeOrThrow(graph, ids.cork).deletedFrom).toEqual([page, ids.shelf])
  expect(graph.getChildren(uses.cork[0]).map((node) => node.name)).toEqual(['Dot'])
})

test('outlining deletes a component when another outlined boolean holds its only instance', async () => {
  const { editor } = await createEditorWithRenderer()
  const { graph } = editor
  const page = editor.state.currentPageId
  const main = graph.createNode('COMPONENT', page, { name: 'Lonely', width: 20, height: 20 })
  graph.createNode('RECTANGLE', main.id, { width: 10, height: 10 })
  const instance = graph.createInstance(main.id, page, { x: 100 })
  if (!instance) {
    throw new Error('Missing instance')
  }
  const booleans = [main.id, instance.id].map((id) => {
    const other = graph.createNode('RECTANGLE', page, { width: 10, height: 10 })
    editor.select([id, other.id])
    editor.booleanOperationSelected('UNION')
    const boolean = getNodeOrThrow(graph, id).parentId ?? 'no parent'
    graph.updateNode(boolean, {
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    return boolean
  })
  editor.select(booleans)
  editor.outlineStrokeSelected()
  expect(booleans.map((id) => graph.getNode(id))).toEqual([undefined, undefined])
  expect(graph.getNode(main.id)).toBeUndefined()
})

test.each<{ name: string; remove: (scene: FlattenScene) => unknown }>([
  { name: 'Remove variant', remove: ({ editor, ids }) => editor.removeVariant(ids.shut) },
  {
    name: 'Delete',
    remove: ({ editor, ids }) => {
      editor.select([ids.shut])
      editor.deleteSelected()
    }
  },
  {
    name: 'the plugin API',
    remove: ({ graph, ids }) => new FigmaAPI(graph).getNodeById(ids.shut)?.remove()
  }
])('a variant removed by $name keeps the properties its set defined', async ({ remove }) => {
  const scene = await componentsToFlatten()
  const { graph, ids, uses } = scene
  graph.updateNode(ids.latch, {
    componentPropertyDefinitions: [
      { id: 'latch:dot', name: 'Show dot', type: 'BOOLEAN', defaultValue: 'true' },
      { id: 'latch:state', name: 'State', type: 'VARIANT', defaultValue: 'Open' }
    ]
  })
  const dot = graph.getChildren(ids.shut)[0]
  graph.updateNode(dot.id, {
    componentPropertyReferences: [{ propertyId: 'latch:dot', field: 'VISIBLE' }]
  })
  const use = new FigmaAPI(graph).wrapNode(uses.shut[0]) as FigmaInstanceNode
  const dotVisible = () => graph.getChildren(use.id)[0].visible
  use.setProperties({ 'Show dot#latch:dot': false })
  remove(scene)
  expect(use.componentProperties).toEqual({
    'Show dot#latch:dot': expect.objectContaining({ type: 'BOOLEAN', value: false })
  })
  expect(dotVisible()).toBe(false)
  use.setProperties({ 'Show dot#latch:dot': true })
  expect(dotVisible()).toBe(true)
})

test('undo gives the properties a removed variant took back to its set alone', async () => {
  const { editor, graph, ids } = await componentsToFlatten()
  const shared = {
    id: 'latch:dot',
    name: 'Show dot',
    type: 'BOOLEAN',
    defaultValue: 'true'
  } as const
  graph.updateNode(ids.latch, { componentPropertyDefinitions: [shared] })
  const definitions = (id: string) => getNodeOrThrow(graph, id).componentPropertyDefinitions
  editor.removeVariant(ids.shut)
  editor.undo.undo()
  expect(definitions(ids.shut)).toEqual([])
  editor.undo.redo()
  expect(definitions(ids.shut)).toEqual([shared])
  expect(definitions(ids.latch)).toEqual([shared])
})

test('a removed variant keeps the property it defines itself beside those of its set', async () => {
  const { editor, graph, ids } = await componentsToFlatten()
  const ofSet = {
    id: 'latch:dot',
    name: 'Show dot',
    type: 'BOOLEAN',
    defaultValue: 'true'
  } as const
  const ofVariant = { id: 'shut:label', name: 'Label', type: 'TEXT', defaultValue: 'Shut' } as const
  graph.updateNode(ids.latch, { componentPropertyDefinitions: [ofSet] })
  graph.updateNode(ids.shut, { componentPropertyDefinitions: [ofVariant] })
  editor.removeVariant(ids.shut)
  expect(getNodeOrThrow(graph, ids.shut).componentPropertyDefinitions).toEqual([ofSet, ofVariant])
})
