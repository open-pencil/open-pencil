import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaNodeProxy, type FigmaSlotNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layersUnder } from '@open-pencil/test-support/fig/traversal'

beforeAll(initCodec)

const isSlot = (node: FigmaNodeProxy): node is FigmaSlotNode => node.type === 'SLOT'

function slotIn(node: Pick<FigmaNodeProxy, 'children'>): FigmaSlotNode {
  return expectDefined(node.children.find(isSlot), 'slot')
}

/** A `Card` component whose slot holds a `Row` with its own slot filled, and a `Card` instance. */
function cardWithFilledRow(): SceneGraph {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const row = figma.createComponent()
  const initial = figma.createRectangle()
  initial.name = 'Default'
  row.createSlot().appendChild(initial)
  const card = figma.createComponent()
  const content = card.createSlot()
  const nested = row.createInstance()
  nested.name = 'Row'
  content.appendChild(nested)
  const body = figma.createFrame()
  body.name = 'Body'
  body.appendChild(figma.createEllipse())
  slotIn(nested).appendChild(body)
  const instance = card.createInstance()
  instance.name = 'Card instance'
  figma.currentPage.appendChild(instance)
  return graph
}

function shown(graph: SceneGraph): string[] {
  const page = graph.getPages()[0]
  const instance = layersUnder(graph, page.id).find((node) => node.name === 'Card instance')
  return layersUnder(graph, expectDefined(instance, 'instance').id).map((node) => node.name)
}

/** Resets the slot of the `Row` in the instance's slot. */
function resetRowSlot(graph: SceneGraph): void {
  const instance = new FigmaAPI(graph).currentPage.children.find(
    (node) => node.name === 'Card instance'
  )
  const row = slotIn(expectDefined(instance, 'instance')).children.find(
    (node) => node.name === 'Row'
  )
  slotIn(expectDefined(row, 'row')).resetSlot()
}

/** Adds a layer to the instance's slot, which makes the instance own what the slot holds. */
function addToSlot(graph: SceneGraph): void {
  const figma = new FigmaAPI(graph)
  const instance = figma.currentPage.children.find((node) => node.name === 'Card instance')
  if (instance?.type !== 'INSTANCE') throw new Error('Missing instance')
  const added = figma.createRectangle()
  added.name = 'Added'
  slotIn(instance).appendChild(added)
}

const saved = async (graph: SceneGraph) =>
  parseFigFile((await exportFigFile(graph)).slice().buffer, { populate: 'first-page' })

const CONTENT = ['Slot', 'Row', 'Slot', 'Default', 'Body', 'Ellipse', 'Added']

describe('saving a slot an instance came to own, holding an instance with a filled slot', () => {
  test('in a new document', async () => {
    const graph = cardWithFilledRow()
    addToSlot(graph)
    expect(shown(graph)).toEqual(CONTENT)
    expect(shown(await saved(graph))).toEqual(CONTENT)
  })

  test('in an opened document, saved twice', async () => {
    const graph = await saved(cardWithFilledRow())
    addToSlot(graph)
    expect(shown(graph)).toEqual(CONTENT)
    expect(shown(await saved(graph))).toEqual(CONTENT)
    expect(shown(await saved(graph))).toEqual(CONTENT)
  })

  test('after the nested slot is reset to its default', async () => {
    const graph = await saved(cardWithFilledRow())
    addToSlot(graph)
    resetRowSlot(graph)
    const reset = ['Slot', 'Row', 'Slot', 'Default', 'Added']
    expect(shown(graph)).toEqual(reset)
    expect(shown(await saved(graph))).toEqual(reset)
  })
})
