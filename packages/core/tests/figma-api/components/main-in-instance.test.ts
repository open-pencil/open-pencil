import { afterEach, describe, expect, test } from 'bun:test'

import {
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  labelItem,
  layerNamed,
  layersIn,
  outline,
  putUseInHost,
  reopen,
  slotOf
} from '#core-tests/helpers/slot-card'

import { FigmaAPI, type FigmaComponentNode, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

// Figma's documentation of appendChild lists the refusal of a new parent inside an instance, and
// that of createComponentFromNode says the node cannot be inside one.

const INTO_INSTANCE = 'Cannot move node. New parent is an instance or is inside of an instance'

interface Setup {
  graph: SceneGraph
  figma: FigmaAPI
  slot: FigmaNodeProxy
  mainSlot: FigmaNodeProxy
  item: FigmaComponentNode
}

function setup(): Setup {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const card = figma.createComponent()
  const mainSlotId = card.createSlot().id
  const instance = card.createInstance()
  const [slotId] = instance.children.map((child) => child.id)
  return {
    graph,
    figma,
    slot: expectDefined(figma.getNodeById(slotId), 'slot'),
    mainSlot: expectDefined(figma.getNodeById(mainSlotId), 'main slot'),
    item: figma.createComponent()
  }
}

/** Runs a refused call and checks the document stays as it was. */
function expectRefused({ graph }: Setup, call: () => unknown, message: string) {
  const layers = () => graph.flattenTree(graph.getPages()[0].id).map(({ node }) => node.id)
  const before = layers()
  expect(call).toThrow(message)
  expect(layers()).toEqual(before)
}

describe('a main component stays out of an instance', () => {
  test.each(['appendChild', 'insertChild'] as const)('%s throws', (method) => {
    const s = setup()
    const frame = s.figma.createFrame()
    frame.appendChild(s.figma.createComponent())
    const inSlot = s.figma.createFrame()
    s.slot.appendChild(inSlot)
    for (const parent of [s.slot, inSlot]) {
      for (const child of [s.item, frame]) {
        const move = () =>
          method === 'appendChild' ? parent.appendChild(child) : parent.insertChild(0, child)
        expectRefused(s, move, `in ${method}: ${INTO_INSTANCE}`)
      }
    }
  })

  test('group, a boolean operation, and combineAsVariants throw', () => {
    const s = setup()
    const other = s.figma.createComponent()
    expectRefused(s, () => s.figma.group([s.item], s.slot), `in group: ${INTO_INSTANCE}`)
    expectRefused(s, () => s.figma.union([s.item, other], s.slot), `in union: ${INTO_INSTANCE}`)
    expectRefused(
      s,
      () => s.figma.combineAsVariants([s.item, other], s.slot),
      `in combineAsVariants: ${INTO_INSTANCE}`
    )
  })

  test('createComponentFromNode throws for a layer in the slot', () => {
    const s = setup()
    const frame = s.figma.createFrame()
    s.slot.appendChild(frame)
    expectRefused(
      s,
      () => s.figma.createComponentFromNode(frame),
      'in createComponentFromNode: Cannot create component from node'
    )
  })

  test('an instance and a plain frame go into the slot, a component into the main slot', () => {
    const { figma, slot, mainSlot, item } = setup()
    slot.appendChild(item.createInstance())
    slot.appendChild(figma.createFrame())
    expect(slot.children.map((child) => child.type)).toEqual(['INSTANCE', 'FRAME'])
    mainSlot.appendChild(item)
    expect(mainSlot.children.map((child) => child.type)).toEqual(['COMPONENT'])
  })
})

describe('cloning and detaching inside an instance', () => {
  async function shownItem() {
    const editor = await cardEditor()
    labelItem(editor)
    fillMainSlot(editor)
    const { graph } = editor
    const proxy = (id: string) => expectDefined(new FigmaAPI(graph).getNodeById(id), 'proxy')
    return { editor, graph, proxy }
  }

  test('a cloned copy of a component is an instance in the slot, which the file keeps', async () => {
    const { editor, graph, proxy } = await shownItem()
    const copy = layerNamed(graph, 'Item', slotOf(graph).id)
    const before = layersIn(graph, slotOf(graph).id)
    editor.recordEdit({ label: 'Script' }, () => {
      expect(proxy(copy.id).clone().type).toBe('INSTANCE')
    })
    const item = ['INSTANCE Item', 'TEXT Label']
    const shown = ['RECTANGLE Default', 'FRAME Wrap', ...item, ...item]
    expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
    editor.undoAction()
    expect(layersIn(graph, slotOf(graph).id)).toEqual(before)
    editor.redoAction()
    expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
    const opened = await reopen(graph)
    expect(layersIn(opened, slotOf(opened).id)).toEqual(shown)
  })

  test('a clone of a layer in a shown component lands beside it, and the script keeps both', async () => {
    const { editor, graph, proxy } = await shownItem()
    const item = layerNamed(graph, 'Item', slotOf(graph).id)
    const label = proxy(layerNamed(graph, 'Label', item.id).id)
    const before = outline(graph)
    editor.recordEdit({ label: 'Script' }, () => {
      const clone = label.clone()
      expect([clone.type, clone.parent?.name]).toEqual(['TEXT', 'Wrap'])
      expect([label.name, label.parent?.id]).toEqual(['Label', item.id])
    })
    const shown = ['RECTANGLE Default', 'FRAME Wrap', 'INSTANCE Item', 'TEXT Label', 'TEXT Label']
    expect(layersIn(graph, slotOf(graph).id)).toEqual(shown)
    const after = outline(graph)
    editor.undoAction()
    expect(outline(graph)).toEqual(before)
    editor.redoAction()
    expect(outline(graph)).toEqual(after)
    const opened = await reopen(graph)
    expect(outline(opened)).toEqual(after)
  })

  test.each(['appendChild', 'insertChild'] as const)(
    '%s takes a layer of a shown component into the slot, as from any instance',
    async (method) => {
      const { editor, graph, proxy } = await shownItem()
      const label = proxy(layerNamed(graph, 'Label', slotOf(graph).id).id)
      const slot = proxy(slotOf(graph).id)
      const before = outline(graph)
      editor.recordEdit({ label: 'Script' }, () => {
        if (method === 'appendChild') {
          slot.appendChild(label)
        } else {
          slot.insertChild(2, label)
        }
      })
      expect(slot.children.map((child) => child.name)).toEqual(['Default', 'Wrap', 'Label'])
      expect(label.parent?.id).toBe(slot.id)
      const after = outline(graph)
      editor.undoAction()
      expect(outline(graph)).toEqual(before)
      editor.redoAction()
      expect(outline(graph)).toEqual(after)
      const opened = await reopen(graph)
      expect(layersIn(opened, slotOf(opened).id)).toEqual([
        'RECTANGLE Default',
        'FRAME Wrap',
        'INSTANCE Item',
        'TEXT Label',
        'TEXT Label'
      ])
    }
  )

  test('a clone of a layer an older build put a component in holds a frame', async () => {
    const { graph, proxy } = await shownItem()
    const held = graph.createNode('FRAME', firstPage(graph), { name: 'Held' })
    proxy(slotOf(graph).id).appendChild(proxy(held.id))
    graph.createNode('COMPONENT', held.id, { name: 'Old' })
    expect(layersIn(graph, proxy(held.id).clone().id)).toEqual(['FRAME Old'])
  })

  test('a clone of a layer of the locked part lands beside the instance', async () => {
    const { graph, proxy } = await shownItem()
    graph.createNode('RECTANGLE', layerNamed(graph, 'Card').id, { name: 'Edge', x: 5, y: 7 })
    graph.syncInstances(layerNamed(graph, 'Card').id)
    const use = layerNamed(graph, 'Use')
    const clone = proxy(layerNamed(graph, 'Edge', use.id).id).clone()
    expect([clone.parent?.id, clone.x, clone.y]).toEqual([firstPage(graph), use.x + 5, use.y + 7])
    const opened = await reopen(graph)
    expect(opened.getChildren(firstPage(opened)).at(-1)?.name).toBe('Edge')
  })

  test('detachInstance leaves no component in the instance around it', async () => {
    const { editor, graph, proxy } = await shownItem()
    putUseInHost(editor)
    const frame = proxy(layerNamed(graph, 'Use').id).detachInstance()
    const shown = ['FRAME Body', 'RECTANGLE Default', 'FRAME Wrap', 'INSTANCE Item', 'TEXT Label']
    expect(layersIn(graph, frame.id)).toEqual(shown)
    const opened = await reopen(graph)
    expect(layersIn(opened, layerNamed(opened, 'Use').id)).toEqual(shown)
  })
})
