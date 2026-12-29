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
  putPanelInItem,
  putSubInPanel,
  putUseInHost,
  reopen,
  slotOf
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import {
  FigmaAPI,
  type FigmaComponentNode,
  type FigmaInstanceNode,
  type FigmaNodeProxy
} from '@open-pencil/core/figma-api'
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

  /** `Held`, in the slot of `Use`, holds a component `Old` an older build put there and an instance. */
  async function heldMain() {
    const shown = await shownItem()
    const { graph, proxy } = shown
    const held = graph.createNode('FRAME', firstPage(graph), { name: 'Held' })
    proxy(slotOf(graph).id).appendChild(proxy(held.id))
    const old = graph.createNode('COMPONENT', held.id, { name: 'Old', width: 30, height: 30 })
    graph.createNode('RECTANGLE', old.id, { name: 'Dot', width: 3, height: 3 })
    const made = graph.createInstance(old.id, firstPage(graph), { name: 'Old use' })
    const use = expectDefined(made, 'use')
    proxy(use.id).resize(50, 40)
    graph.reparentNode(use.id, held.id)
    return { ...shown, held, old, use }
  }

  test('a clone of a layer an older build put a component in holds a frame', async () => {
    const { graph, proxy, held, old, use } = await heldMain()
    proxy(layerNamed(graph, 'Dot', use.id).id).opacity = 0.5
    const clone = proxy(held.id).clone()
    const shown = ['FRAME Old', 'RECTANGLE Dot', 'INSTANCE Old use', 'RECTANGLE Dot']
    expect(layersIn(graph, clone.id)).toEqual(shown)
    const cloned = layerNamed(graph, 'Old use', clone.id)
    expect(cloned).toMatchObject({ componentId: old.id, width: 50, height: 40 })
    expect(layerNamed(graph, 'Dot', cloned.id).opacity).toBe(0.5)
    const opened = await reopen(graph)
    const last = expectDefined(opened.getChildren(slotOf(opened).id).at(-1), 'clone')
    expect(layersIn(opened, last.id)).toEqual(shown)
  })

  test('a clone shows the original of a component swapped in or nested in one cloned with it', async () => {
    const { graph, proxy, held, old } = await heldMain()
    const deep = graph.createNode('COMPONENT', held.id, { name: 'Deep' })
    graph.createInstance(old.id, deep.id, { name: 'Inner' })
    graph.createInstance(deep.id, held.id, { name: 'Deep use' })
    const outer = graph.createNode('COMPONENT', firstPage(graph), { name: 'Outer' })
    graph.createInstance(layerNamed(graph, 'Item').id, outer.id, { name: 'Swapped' })
    const outerUse = expectDefined(graph.createInstance(outer.id, held.id), 'outer use')
    graph.swapInstanceComponent(outerUse.childIds[0], old.id)
    const shown = (rootId: string) =>
      graph.flattenTree(rootId).flatMap(({ node }) => node.componentId ?? [])
    expect(shown(proxy(held.id).clone().id)).toEqual(shown(held.id))
    await reopen(graph)
  })

  test.each<[string, (held: Awaited<ReturnType<typeof heldMain>>) => void]>([
    [
      'detaching the instance around it inside another one',
      ({ editor, graph, proxy }) => {
        putUseInHost(editor)
        proxy(layerNamed(graph, 'Use').id).detachInstance()
      }
    ],
    [
      'the first edit of the slot it is in',
      ({ graph, proxy, old }) => {
        const other = layerNamed(graph, 'Card').id
        const use = expectDefined(graph.createInstance(other, firstPage(graph)), 'use')
        use.name = 'Other use'
        const slot = slotOf(graph, 'Other use')
        graph.reparentNode(old.id, slot.id)
        proxy(layerNamed(graph, 'Default', slot.id).id).x = 4
      }
    ]
  ])('a component an older build put in a slot stays one after %s', async (_, edit) => {
    const setup = await heldMain()
    const { graph, old } = setup
    graph.createInstance(old.id, firstPage(graph), { name: 'Page use', y: 2000 })
    edit(setup)
    expect(graph.getNode(old.id)?.type).toBe('COMPONENT')
    const opened = await reopen(graph)
    const use = layerNamed(opened, 'Page use')
    expect(opened.getNode(use.componentId ?? '')?.name).toBe('Old')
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

  /** `Item` holds an instance `Panel use` whose own slot holds `Base`; `node` gives those `Use` shows. */
  async function nestedSlots(prepare: (editor: Editor) => void = () => undefined) {
    const editor = await cardEditor()
    putPanelInItem(editor)
    prepare(editor)
    fillMainSlot(editor)
    const { graph } = editor
    const figma = new FigmaAPI(graph)
    const idOf = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id).id
    const node = (name: string) => expectDefined(figma.getNodeById(idOf(name)), name)
    return { editor, graph, figma, idOf, node }
  }

  // Claiming the outer slot gives the layers inside the component it shows new ids.
  test.each(['appendChild', 'insertChild'] as const)(
    '%s moves a layer to a slot in the one it is in',
    async (method) => {
      const { editor, graph, node, idOf } = await nestedSlots()
      const [child, parent] = [node('Default'), node('Panel slot')]
      const before = outline(graph)
      editor.recordEdit({ label: 'Script' }, () => {
        if (method === 'appendChild') {
          parent.appendChild(child)
        } else {
          parent.insertChild(0, child)
        }
      })
      expect([child.parent?.id, parent.id]).toEqual([idOf('Panel slot'), idOf('Panel slot')])
      const place = parent.children.map(({ name }) => name)
      expect(place.at(method === 'appendChild' ? -1 : 0)).toBe('Default')
      const after = outline(graph)
      editor.undoAction()
      expect(outline(graph)).toEqual(before)
      editor.redoAction()
      expect(outline(graph)).toEqual(after)
    }
  )

  test.each<[string, (slot: FigmaNodeProxy, layer: FigmaNodeProxy, figma: FigmaAPI) => void]>([
    ['a layer added to the slot', (slot, _, figma) => slot.appendChild(figma.createRectangle())],
    ['a layer of the slot moved', (_, layer) => (layer.x = 5)],
    ['a layer of the slot removed', (_, layer) => layer.remove()],
    ['a layer of the slot cloned', (_, layer) => void layer.clone()]
  ])('a script keeps the nodes and ids it holds after %s', async (_, edit) => {
    const { figma, node, idOf } = await nestedSlots()
    const base = node('Base')
    const heldId = base.id
    edit(node('Body'), node('Default'), figma)
    expect(idOf('Base')).not.toBe(heldId)
    expect([base.name, base.id]).toEqual(['Base', idOf('Base')])
    expect(figma.getNodeById(heldId)).toBe(base)
    expect(figma.getNodeById(base.id)).toBe(base)
  })

  test('an id a script read between two slot edits that change it names the layer', async () => {
    const { graph, figma, node, idOf } = await nestedSlots(putSubInPanel)
    const ids = [idOf('Dot')]
    for (const slot of ['Body', 'Panel slot']) {
      node(slot).appendChild(figma.createRectangle())
      ids.push(idOf('Dot'))
    }
    expect(new Set(ids).size).toBe(3)
    const found = ids.map((id) => figma.getNodeById(id)?.id)
    expect(found).toEqual(ids.map(() => idOf('Dot')))
    expect(graph.getNode(ids[1])).toBeUndefined()
  })

  test('a layer an undo puts back is found under its id again', async () => {
    const { editor, figma, node, idOf } = await nestedSlots()
    const base = node('Base')
    const heldId = base.id
    editor.recordEdit({ label: 'Script' }, () => base.clone())
    expect(base.id).toBe(heldId)
    editor.recordEdit({ label: 'Script' }, () => node('Default').clone())
    expect(base.id).not.toBe(heldId)
    editor.undoAction()
    const found = expectDefined(figma.getNodeById(heldId), 'found')
    expect([found.id, found.name]).toEqual([heldId, 'Base'])
    expect([base.id, base.name]).toEqual([heldId, 'Base'])
    editor.redoAction()
    expect([base.id, base.name]).toEqual([idOf('Base'), 'Base'])
  })

  test.each<[string, (nested: Awaited<ReturnType<typeof nestedSlots>>) => void]>([
    [
      'another API of the document',
      ({ graph, idOf }) => new FigmaAPI(graph).getNodeById(idOf('Default'))?.remove()
    ],
    [
      'the editor',
      ({ editor, idOf }) => {
        editor.select([idOf('Default')])
        editor.deleteSelected()
      }
    ]
  ])('a script keeps the nodes and ids it holds after a slot edit of %s', async (_, edit) => {
    const nested = await nestedSlots()
    const { figma, node, idOf } = nested
    const base = node('Base')
    const heldId = base.id
    edit(nested)
    expect(idOf('Base')).not.toBe(heldId)
    expect([base.removed, base.id, base.name]).toEqual([false, idOf('Base'), 'Base'])
    expect(figma.getNodeById(heldId)).toBe(base)
  })

  test.each<[string, (use: FigmaInstanceNode, other: FigmaComponentNode) => void]>([
    ['a variant switch', (use) => use.setProperties({ State: 'B' })],
    ['a swap', (use, other) => use.swapComponent(other)]
  ])('%s removes a child read before it, and its undo one read after it', async (_, change) => {
    const { editor, graph } = await shownItem()
    const figma = new FigmaAPI(graph)
    const variant = (state: string) => {
      const component = figma.createComponent()
      component.name = `State=${state}`
      const label = figma.createRectangle()
      label.name = 'Label'
      component.appendChild(label)
      return component
    }
    const [first, other] = [variant('A'), variant('B')]
    figma.combineAsVariants([first, other], figma.currentPage)
    const use = first.createInstance()
    const label = () => expectDefined(use.children.at(0), 'label')
    const before = label()
    const beforeId = before.id
    editor.recordEdit({ label: 'Script' }, () => change(use, other))
    const after = label()
    const afterId = after.id
    expect([before.removed, figma.getNodeById(beforeId)]).toEqual([true, null])
    expect([after.removed, after.name]).toEqual([false, 'Label'])
    editor.undoAction()
    expect([before.removed, after.removed, figma.getNodeById(afterId)]).toEqual([false, true, null])
    expect(figma.getNodeById(beforeId)).toBe(before)
    editor.redoAction()
    expect([before.removed, after.removed]).toEqual([true, false])
  })

  test('a node held since before its layer changed type follows the next slot edit', async () => {
    const { figma, node, idOf } = await nestedSlots(putSubInPanel)
    const held = node('Sub')
    node('Panel slot').appendChild(figma.createRectangle())
    const typed = node('Sub')
    expect([held.type, typed === held]).toEqual(['INSTANCE', false])
    node('Body').appendChild(figma.createRectangle())
    expect([held.id, held.name]).toEqual([idOf('Sub'), 'Sub'])
    expect(node('Sub')).toBe(typed)
  })

  test('a layer removed after a slot edit gave it another id stays removed', async () => {
    const { figma, node } = await nestedSlots()
    const base = node('Base')
    const heldId = base.id
    node('Default').remove()
    const laterId = base.id
    base.remove()
    expect(base.removed).toBe(true)
    expect([heldId, laterId].map((id) => figma.getNodeById(id))).toEqual([null, null])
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
