import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

beforeAll(async () => {
  await initCodec()
})

/** A card places two copies of the same icon inside a frame in its own slot. */
async function savedCard() {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const icon = api.createComponent()
  icon.appendChild(api.createRectangle())
  const card = api.createComponent()
  card.createSlot()
  const instance = card.createInstance()
  const row = api.createFrame()
  row.appendChild(icon.createInstance())
  row.appendChild(icon.createInstance())
  instance.children[0].appendChild(row)
  return { bytes: await exportFigFile(graph), cardId: instance.id, iconId: icon.id }
}

async function openCard(bytes: Uint8Array, cardId: string, iconId: string) {
  const graph = await parseFigFile(bytes.slice().buffer)
  const api = new FigmaAPI(graph)
  const card = api.wrapNode(cardId)
  const slot = card.children[0]
  expect(ownsSlotContent(graph, expectDefined(graph.getNode(slot.id)))).toBe(true)
  const [first, second] = slot.children[0].children
  expect([first.mainComponent?.id, second.mainComponent?.id]).toEqual([iconId, iconId])
  const source = api.wrapNode(iconId).children[0]
  const values = () => [source.opacity, first.children[0].opacity, second.children[0].opacity]
  return { graph, card, first, second, source, values }
}

for (const mode of ['regular', 'full']) {
  test(`${mode} save keeps slot copies editable through a local edit, a master edit and a reset`, async () => {
    const { bytes, cardId, iconId } = await savedCard()
    const save = (graph: SceneGraph) =>
      exportFigFile(mode === 'full' ? cloneSceneGraphForFigExport(graph) : graph)
    const original = await openCard(bytes, cardId, iconId)
    original.first.children[0].opacity = 0.25
    original.source.opacity = 0.5
    original.graph.syncInstances(iconId)
    expect(original.values()).toEqual([0.5, 0.25, 0.5])

    const edited = await openCard(await save(original.graph), cardId, iconId)
    expect(edited.values()).toEqual([0.5, 0.25, 0.5])
    edited.second.children[0].opacity = 0.75
    edited.first.resetOverrides()
    expect(edited.values()).toEqual([0.5, 0.5, 0.75])

    const reset = await openCard(await save(edited.graph), cardId, iconId)
    expect(reset.values()).toEqual([0.5, 0.5, 0.75])
    reset.source.opacity = 1
    reset.graph.syncInstances(iconId)
    expect(reset.values()).toEqual([1, 1, 0.75])
  })
}

test.each(['card', 'icon'])(
  'resetting the %s in a claimed slot restores the template’s own opacity',
  (root) => {
    const graph = new SceneGraph()
    const api = new FigmaAPI(graph)
    const icon = api.createComponent()
    icon.appendChild(api.createRectangle())
    const card = api.createComponent()
    const slot = card.createSlot()
    const template = icon.createInstance()
    slot.appendChild(template)
    template.children[0].opacity = 0.6

    const copy = card.createInstance()
    const content = copy.children[0]
    const placed = content.children[0]
    const extra = api.createRectangle()
    content.appendChild(extra)
    expect(graph.getNode(placed.id)?.componentId).toBe(template.id)
    const shape = placed.children[0]
    shape.opacity = 0.25
    if (root === 'card') copy.removeOverrides()
    else placed.removeOverrides()

    expect(content.children.map((node) => node.id)).toEqual([placed.id, extra.id])
    expect(placed.children[0].id).toBe(shape.id)
    expect(shape.opacity).toBe(0.6)
    expect(template.children[0].opacity).toBe(0.6)
    expect(icon.children[0].opacity).toBe(1)
  }
)

test.each(['Icon', 'Replacement', 'Direct'])(
  'reset follows a property-driven swap to %s inside assigned slot content',
  (name) => {
    const graph = new SceneGraph()
    const api = new FigmaAPI(graph)
    const original = api.createComponent()
    original.name = 'Icon'
    original.appendChild(api.createRectangle())
    const replacement = api.createComponent()
    replacement.name = name
    replacement.appendChild(api.createRectangle())
    replacement.createSlot()

    const button = api.createComponent()
    const icon = button.addComponentProperty('Icon', 'INSTANCE_SWAP', original.id)
    const glyph = original.createInstance()
    button.appendChild(glyph)
    glyph.componentPropertyReferences = { mainComponent: icon }
    const card = api.createComponent()
    card.createSlot()
    const copy = card.createInstance()
    const action = button.createInstance()
    copy.children[0].appendChild(action)
    action.setProperties({ [icon]: replacement.id })
    const swapped = action.children[0]
    const supplied = api.createRectangle()
    swapped.children[1].appendChild(supplied)
    swapped.children[0].opacity = 0.25

    if (name === 'Direct') swapped.removeOverrides()
    else copy.removeOverrides()

    const [reset] = action.children
    expect(reset.id).toBe(swapped.id)
    expect(reset.mainComponent?.id).toBe(replacement.id)
    expect(reset.children[1].children.map((node) => node.id)).toEqual([supplied.id])
    expect(reset.children[0].opacity).toBe(1)
  }
)

test('removing card overrides updates instances inside its assigned slot without replacing the row', async () => {
  const { bytes, cardId, iconId } = await savedCard()
  const { card, first, second, values } = await openCard(bytes, cardId, iconId)
  first.children[0].opacity = 0.25
  second.children[0].opacity = 0.75
  card.removeOverrides()
  expect(card.children[0].children[0].children.map((node) => node.id)).toEqual([
    first.id,
    second.id
  ])
  expect(values()).toEqual([1, 1, 1])
})
