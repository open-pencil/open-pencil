import { afterEach, describe, expect, test } from 'bun:test'

import {
  cardEditor,
  disposeCardEditors,
  fillMainSlot,
  firstPage,
  layerNamed
} from '#core-tests/helpers/slot-card'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { interactionTargetIds, resolvedInteractions } from '@open-pencil/scene-graph/interactions'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

const CHAIN = ['Other', 'Middle', 'Leaf'] as const
type ChainComponent = (typeof CHAIN)[number]

const TARGETS = ['Label', 'Leaf', 'Mark', 'Item', 'Dot'] as const

/**
 * `Item`, which the slot of `Use` shows, holds `Outer use`, which `Use` swaps to `Other`. That
 * holds an instance of `Middle`, which holds one of `Leaf`: its own, or the one `Other` swaps it
 * to. `Use` changes a text in `Leaf` and has layers there go to each of `TARGETS`. The components
 * in `inBoard` are in a frame, so a copy of the frame pastes them anew.
 */
async function nestedCopies(inBoard: readonly ChainComponent[], swappedInOther: boolean) {
  const editor = await cardEditor()
  const { graph } = editor
  const page = firstPage(graph)
  const board = graph.createNode('FRAME', page, { name: 'Board', y: 1200 })
  const component = (name: ChainComponent) =>
    graph.createNode('COMPONENT', inBoard.includes(name) ? board.id : page, { name })
  const [other, middle, leaf] = CHAIN.map(component)
  const plain = graph.createNode('COMPONENT', page, { name: 'Plain' })
  const label = graph.createNode('TEXT', leaf.id, { name: 'Label', text: 'Hi' })
  for (const name of TARGETS) {
    graph.createNode('RECTANGLE', leaf.id, { name: `To ${name}` })
  }
  const leafUse = expectDefined(
    graph.createInstance(swappedInOther ? plain.id : leaf.id, middle.id, { name: 'Leaf use' })
  )
  const middleUse = expectDefined(graph.createInstance(middle.id, other.id, { name: 'Middle use' }))
  if (swappedInOther) {
    const shown = layerNamed(graph, 'Leaf use', middleUse.id)
    graph.swapInstanceComponent(shown.id, leaf.id, { keepName: true })
  }
  const item = layerNamed(graph, 'Item')
  const outerUse = expectDefined(graph.createInstance(plain.id, item.id, { name: 'Outer use' }))
  const mark = graph.createNode('RECTANGLE', item.id, { name: 'Mark' })
  const dot = graph.createNode('RECTANGLE', page, { name: 'Dot' })
  fillMainSlot(editor)
  const inUse = (name: string) => layerNamed(graph, name, layerNamed(graph, 'Use').id)
  graph.swapInstanceComponent(inUse('Outer use').id, other.id, { keepName: true })
  editor.updateNodeWithUndo(inUse('Label').id, { text: 'Own' })
  const targets = { Label: label, Leaf: leaf, Mark: mark, Item: item, Dot: dot }
  for (const name of TARGETS) {
    const link = inUse(`To ${name}`)
    graph.updateNode(link.id, {
      interactions: [
        {
          id: '7:1',
          trigger: { type: 'ON_CLICK' },
          actions: [
            {
              type: 'LINK',
              navigation: 'SCROLL_TO',
              targetId: targets[name].id,
              transition: null
            }
          ]
        }
      ]
    })
    recordInstanceOverride(graph, link.id, ['interactions'])
  }
  const componentLayers = [outerUse, mark, middleUse, leafUse, label].filter(
    ({ id }) => !graph.isDescendant(id, board.id)
  )
  return { editor, graph, board, dot, shown: inUse('Item'), componentLayers }
}

/** The text of `Label` in `item`, and the layers the links there go to. */
function shownIn(graph: SceneGraph, item: SceneNode) {
  const links = TARGETS.map((name) => {
    const link = layerNamed(graph, `To ${name}`, item.id)
    return interactionTargetIds(resolvedInteractions(graph, link)).at(0)
  })
  return { text: layerNamed(graph, 'Label', item.id).text, links }
}

function expectOwn(graph: SceneGraph, item: SceneNode, dotId: string): void {
  const inItem = (name: string) => layerNamed(graph, name, item.id).id
  const leafId = expectDefined(layerNamed(graph, 'Leaf use', item.id).componentId)
  const own = {
    text: 'Own',
    links: [inItem('Label'), leafId, inItem('Mark'), item.id, dotId]
  }
  expect(shownIn(graph, item)).toEqual(own)
  const components = [...graph.getAllNodes()].filter(({ type }) => type === 'COMPONENT')
  for (const { id } of components) {
    graph.syncInstances(id)
  }
  expect(shownIn(graph, item)).toEqual(own)
}

type NestedCopies = Awaited<ReturnType<typeof nestedCopies>>

/** Copies the shown `Item` with its components, runs `beforePaste` and checks what is pasted. */
async function expectPastedOwn(nested: NestedCopies, beforePaste?: () => void): Promise<void> {
  const { editor, graph, board, dot, shown, componentLayers } = nested
  editor.select([shown, board, dot, ...componentLayers].map(({ id }) => id))
  const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
  editor.clearSelection()
  beforePaste?.()
  await editor.pasteSnapshot(snapshot, { x: 900, y: 900 })
  const pasted = [...editor.state.selectedIds].map((id) => expectDefined(graph.getNode(id)))
  const [item, pastedDot] = ['Item', 'Dot'].map((name) =>
    expectDefined(
      pasted.find((node) => node.name === name),
      name
    )
  )
  expectOwn(graph, item, pastedDot.id)
  editor.undoAction()
  editor.redoAction()
  editor.flushComponentSync()
  expectOwn(graph, expectDefined(graph.getNode(item.id)), pastedDot.id)
}

const SUBSETS = CHAIN.reduce<ChainComponent[][]>(
  (subsets, name) => subsets.flatMap((subset) => [subset, [...subset, name]]),
  [[]]
)

describe.each([false, true])(
  'the copy of a component with nested instances, swapped inside: %p',
  (swappedInOther) => {
    test.each(SUBSETS.map((inBoard) => [inBoard.join(', ') || 'no component', inBoard] as const))(
      'pasted with %s anew keeps what is changed in it',
      async (_, inBoard) => {
        await expectPastedOwn(await nestedCopies(inBoard, swappedInOther))
      }
    )

    test('duplicated keeps it too', async () => {
      const { editor, graph, dot, shown } = await nestedCopies([], swappedInOther)
      const clone = editor.duplicateNode(shown, firstPage(graph), { x: 0, y: 900 })
      expectOwn(graph, expectDefined(clone), dot.id)
    })

    test('turned into an instance by an edit of the slot keeps it too', async () => {
      const { editor, graph, dot, shown } = await nestedCopies([], swappedInOther)
      editor.select([layerNamed(graph, 'Default', layerNamed(graph, 'Use').id).id])
      editor.deleteSelected()
      const turned = expectDefined(graph.getNode(shown.id))
      expect(turned.type).toBe('INSTANCE')
      expectOwn(graph, turned, dot.id)
    })
  }
)

test('a copy keeps what is changed in it when a component on the way was deleted since', async () => {
  const nested = await nestedCopies(['Leaf'], false)
  const middle = layerNamed(nested.graph, 'Middle')
  await expectPastedOwn(nested, () => nested.graph.deleteNode(middle.id))
})
