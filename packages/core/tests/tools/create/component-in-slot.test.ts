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
