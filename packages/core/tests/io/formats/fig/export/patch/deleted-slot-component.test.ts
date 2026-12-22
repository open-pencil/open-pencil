import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import {
  exportFigFile,
  isFigPagePending,
  parseFigFile,
  populateFigPage
} from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { createShaderEffect, withShaderPaints } from '@open-pencil/scene-graph/shaders'

beforeAll(initCodec)

type SlotOwner = 'page' | 'component'

/**
 * An `Icon` component on the first page, and an instance of it in the slot of a `Card` instance.
 * The `Card` instance is on a `Screens` page, or inside a `Host` component on the first page.
 */
async function slotFile(owner: SlotOwner) {
  const source = new SceneGraph()
  const figma = new FigmaAPI(source)
  const originalPage = figma.currentPage.name
  const icon = figma.createComponent()
  icon.name = 'Icon'
  icon.appendChild(figma.createEllipse())
  const card = figma.createComponent()
  card.name = 'Card'
  card.createSlot()
  const instance = card.createInstance()
  if (owner === 'component') {
    const host = figma.createComponent()
    host.name = 'Host'
    host.appendChild(instance)
  }
  const screens = figma.createPage()
  screens.name = 'Screens'
  if (owner === 'page') screens.appendChild(instance)
  const slot = instance.children.find((child) => child.type === 'SLOT')
  if (!slot || slot.type !== 'SLOT') throw new Error('Missing Card slot')
  slot.appendChild(icon.createInstance())
  const unrelated = figma.createPage()
  unrelated.name = 'Unrelated'
  unrelated.appendChild(figma.createRectangle())
  return { input: await exportFigFile(source), iconId: icon.id, originalPage }
}

function pageNamed(graph: SceneGraph, name: string): SceneNode {
  const page = graph.getPages().find((node) => node.name === name)
  if (!page) throw new Error(`Missing page ${name}`)
  return page
}

/** Every save keeps the slot's `Icon` instance with its layers, and `Icon` off the first page. */
async function expectSavesKeepTheSlot(graph: SceneGraph, originalPage: string, owner: SlotOwner) {
  for (let save = 0; save < 2; save++) {
    const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer, {
      populate: 'all'
    })
    const original = pageNamed(reopened, originalPage)
    expect(reopened.getChildren(original.id).map((node) => node.name)).not.toContain('Icon')
    const ownerParent =
      owner === 'page'
        ? pageNamed(reopened, 'Screens')
        : reopened.getChildren(original.id).find((node) => node.name === 'Host')
    const [reopenedCard] = reopened.getChildren(ownerParent?.id ?? '')
    const [reopenedSlot] = reopened.getChildren(reopenedCard?.id ?? '')
    const [reopenedIcon] = reopened.getChildren(reopenedSlot?.id ?? '')
    expect(reopenedIcon?.type).toBe('INSTANCE')
    expect(reopened.getChildren(reopenedIcon?.id ?? '').map((node) => node.type)).toEqual([
      'ELLIPSE'
    ])
  }
}

/** A Shader effect on a new layer: a document with one is written whole rather than patched. */
function addShaderLayer(graph: SceneGraph): void {
  const { effect, shader } = createShaderEffect({ components: [{ type: 'WaveDistortion' }] })
  graph.images.set(shader.image, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7]))
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { effects: [effect] })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], [effect]) })
}

test('saves twice after deleting a main component used in an unopened slot', async () => {
  const { input, iconId, originalPage } = await slotFile('page')
  const graph = await parseFigFile(input.slice().buffer, { populate: 'first-page' })
  const other = pageNamed(graph, 'Unrelated')
  expect(isFigPagePending(graph, pageNamed(graph, 'Screens').id)).toBe(true)
  expect(isFigPagePending(graph, other.id)).toBe(true)
  graph.deleteNode(iconId)

  await expectSavesKeepTheSlot(graph, originalPage, 'page')
  expect(isFigPagePending(graph, other.id)).toBe(true)
})

test('saves after deleting a main component used in a slot on a page already loaded', async () => {
  const { input, iconId, originalPage } = await slotFile('page')
  const graph = await parseFigFile(input.slice().buffer, { populate: 'first-page' })
  expect(populateFigPage(graph, pageNamed(graph, 'Screens').id)).toBe(true)
  graph.deleteNode(iconId)

  await expectSavesKeepTheSlot(graph, originalPage, 'page')
})

test('saves after deleting a main component used in a slot inside a component on the open page', async () => {
  const { input, iconId, originalPage } = await slotFile('component')
  const graph = await parseFigFile(input.slice().buffer, { populate: 'first-page' })
  graph.deleteNode(iconId)

  await expectSavesKeepTheSlot(graph, originalPage, 'component')
})

test('a whole save, not a patch, keeps a slot whose main component was deleted', async () => {
  const { input, iconId, originalPage } = await slotFile('page')
  const graph = await parseFigFile(input.slice().buffer, { populate: 'first-page' })
  graph.deleteNode(iconId)
  addShaderLayer(graph)

  await expectSavesKeepTheSlot(graph, originalPage, 'page')
})
