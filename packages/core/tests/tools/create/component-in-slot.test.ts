import { afterEach, expect, test } from 'bun:test'

import {
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  layerNamed,
  layersIn,
  putPanelInItem,
  reopen,
  slotOf
} from '#core-tests/helpers/slot-card'
import { getTool } from '#core-tests/helpers/tools'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneNode } from '@open-pencil/scene-graph'

import { applyOperations } from '#core/tools/analyze/diff/apply'

afterEach(disposeCardEditors)

const COMPONENT = '<Component name="Made" w={20} h={20} />'

const calls: Array<[string, string, (slotId: string, layerId: string) => Record<string, unknown>]> =
  [
    ['a component', 'render', (parent_id) => ({ parent_id, jsx: COMPONENT })],
    [
      'a frame holding one',
      'render',
      (parent_id) => ({ parent_id, jsx: `<Frame name="Made in">${COMPONENT}</Frame>` })
    ],
    [
      'an instance with one in its slot',
      'render',
      () => ({ jsx: `<Instance of="Card" name="Made use">${COMPONENT}</Instance>` })
    ],
    ['a component', 'replace_node', (_, id) => ({ id, jsx: COMPONENT })]
  ]

test.each(calls)('%s is refused in a slot by %s', async (_, name, args) => {
  const { graph } = await cardEditor()
  const outline = () => layersIn(graph, firstPage(graph))
  const before = outline()
  const input = args(slotOf(graph).id, layerNamed(graph, 'Default', slotOf(graph).id).id)
  const call = Promise.resolve(getTool(name).execute(new FigmaAPI(graph), input))
  await expect(call).rejects.toThrow('An instance cannot hold a main component')
  expect(outline()).toEqual(before)
  await reopen(graph)
})

test('convert_to_components converts nothing when one layer is inside an instance', async () => {
  const { graph } = await cardEditor()
  const page = firstPage(graph)
  const free = graph.createNode('FRAME', page, { name: 'Free' })
  const inSlot = layerNamed(graph, 'Default', slotOf(graph).id)
  const before = layersIn(graph, page)
  const result = await getTool('convert_to_components').execute(new FigmaAPI(graph), {
    ids: [free.id, inSlot.id]
  })
  expect(result).toEqual({
    error: `Layers inside an instance cannot become components: ${inSlot.id}`
  })
  expect(layersIn(graph, page)).toEqual(before)
})

test('convert_to_components converts a layer named twice once', async () => {
  const { graph } = await cardEditor()
  const page = firstPage(graph)
  const free = graph.createNode('FRAME', page, { name: 'Free' })
  const result = await getTool('convert_to_components').execute(new FigmaAPI(graph), {
    ids: [free.id, free.id]
  })
  expect(result).toMatchObject({ converted: [{ name: 'Free', originalId: free.id }] })
  expect(layersIn(graph, page)).toContain('COMPONENT Free')
})

test('delete_nodes reaches layers whose ids it changed on the way', async () => {
  const editor = await cardEditor()
  putPanelInItem(editor)
  fillMainSlot(editor)
  const { graph } = editor
  const use = layerNamed(graph, 'Use').id
  const ids = ['Default', 'Base'].map((name) => layerNamed(graph, name, use).id)
  await getTool('delete_nodes').execute(new FigmaAPI(graph), { ids })
  const left = layersIn(graph, slotOf(graph).id)
  expect(left).toEqual(['FRAME Wrap', 'INSTANCE Item', 'INSTANCE Panel use', 'FRAME Panel slot'])
})

test('an instance renders into a slot', async () => {
  const { graph } = await cardEditor()
  await getTool('render').execute(new FigmaAPI(graph), {
    parent_id: slotOf(graph).id,
    jsx: '<Instance of="Item" name="Item use" />'
  })
  expect(layersIn(graph, slotOf(graph).id)).toEqual(['RECTANGLE Default', 'INSTANCE Item use'])
})

/** A slot whose shown component holds an instance with a slot of its own, holding `Base` and `Second`. */
async function nestedSlotCard() {
  const editor = await cardEditor()
  putPanelInItem(editor)
  const { graph } = editor
  graph.createNode('TEXT', slotOf(graph, 'Panel').id, { name: 'Second', text: 'Hi' })
  graph.syncInstances(layerNamed(graph, 'Panel').id)
  fillMainSlot(editor)
  const idOf = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id).id
  return { graph, figma: new FigmaAPI(graph), idOf }
}

test('a patch reorders layers whose ids an update in it changed', async () => {
  const { graph, figma, idOf } = await nestedSlotCard()
  const heldId = idOf('Base')
  const results = await applyOperations(
    figma,
    [
      { kind: 'update', path: '/Default', id: idOf('Default'), removed: [], added: ['x={5}'] },
      { kind: 'move', path: '/Base', id: heldId, index: 1 }
    ],
    { dryRun: false, force: true }
  )
  expect(idOf('Base')).not.toBe(heldId)
  expect(graph.getChildren(idOf('Panel slot')).map(({ name }) => name)).toEqual(['Second', 'Base'])
  expect(results).toMatchObject([
    { id: idOf('Default'), status: 'applied' },
    { id: idOf('Base'), status: 'moved' }
  ])
})

test('a patch updates a layer whose id an earlier update in it changed', async () => {
  const { graph, figma, idOf } = await nestedSlotCard()
  const heldId = idOf('Base')
  await applyOperations(
    figma,
    [
      { kind: 'update', path: '/Default', id: idOf('Default'), removed: [], added: ['x={5}'] },
      { kind: 'update', path: '/Base', id: heldId, removed: [], added: ['x={7}'] }
    ],
    { dryRun: false, force: true }
  )
  expect(idOf('Base')).not.toBe(heldId)
  graph.syncInstances(layerNamed(graph, 'Panel').id)
  expect(graph.getNode(idOf('Base'))?.x).toBe(7)
})

test.each<[string, string, object, Partial<SceneNode>]>([
  [
    'update_node',
    'Second',
    { skew: 10, font_size: 30, font_weight: 700 },
    { skew: 10, fontSize: 30, fontWeight: 700 }
  ],
  [
    'set_layout',
    'Panel slot',
    { direction: 'HORIZONTAL' },
    { layoutMode: 'HORIZONTAL', primaryAxisSizing: 'HUG' }
  ]
])('%s writes to a layer named by the id it had before a slot edit', async (...call) => {
  const [tool, name, args, fields] = call
  const { graph, figma, idOf } = await nestedSlotCard()
  const id = idOf(name)
  figma.getNodeById(idOf('Default'))?.remove()
  expect(idOf(name)).not.toBe(id)
  await getTool(tool).execute(figma, { id, ...args })
  expect(graph.getNode(idOf(name))).toMatchObject(fields)
})
