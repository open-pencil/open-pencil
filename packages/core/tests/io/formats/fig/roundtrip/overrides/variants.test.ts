import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

beforeAll(async () => {
  await initCodec()
})

/** Each card variant sets the same button's label and icon differently. */
async function savedCards(buttonKind: 'component' | 'variant' = 'component') {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const button = api.createComponent()
  const buttons = [button]
  if (buttonKind === 'variant') {
    button.name = 'Size=Small'
    const large = api.createComponent()
    large.name = 'Size=Large'
    buttons.push(large)
  }
  const owner = buttonKind === 'variant' ? api.combineAsVariants(buttons, api.currentPage) : button
  const title = owner.addComponentProperty('Title', 'TEXT', 'Default')
  const show = owner.addComponentProperty('Show', 'BOOLEAN', true)
  for (const component of buttons) {
    const label = api.createText()
    component.appendChild(label)
    label.componentPropertyReferences = { characters: title }
    const icon = api.createRectangle()
    component.appendChild(icon)
    icon.componentPropertyReferences = { visible: show }
  }
  const variant = (state: string, visible: boolean) => {
    const card = api.createComponent()
    card.name = `State=${state}`
    const action = button.createInstance()
    card.appendChild(action)
    action.setProperties({ [title]: state, [show]: visible })
    return card
  }
  const first = variant('First', true)
  const second = variant('Second', false)
  api.combineAsVariants([first, second], api.currentPage)
  const ids = Array.from({ length: 3 }, () => first.createInstance().id)
  const open = async (data: Uint8Array) => {
    const graph = await parseFigFile(data.slice().buffer)
    const figma = new FigmaAPI(graph)
    const instance = (node: FigmaNodeProxy) => {
      expect(node.type).toBe('INSTANCE')
      return node as FigmaInstanceNode
    }
    const cards = ids.map((id) => instance(figma.wrapNode(id)))
    const actions = cards.map((card) => instance(card.children[0]))
    const source = instance(figma.wrapNode(first.id).children[0])
    const property = (name: string) =>
      expectDefined(
        Object.keys(source.componentProperties).find((key) => key.startsWith(`${name}#`))
      )
    const title = property('Title')
    const show = property('Show')
    const values = (action: FigmaInstanceNode) => {
      const pair = [action.componentProperties[title].value, action.componentProperties[show].value]
      expect([action.children[0].characters, action.children[1].visible]).toEqual(pair)
      return pair
    }
    return { graph, cards, actions, source, title, show, values: () => actions.map(values) }
  }
  return { open, original: await open(await exportFigFile(graph)), firstId: first.id }
}

for (const mode of ['regular', 'full']) {
  const save = (graph: SceneGraph) =>
    exportFigFile(mode === 'full' ? cloneSceneGraphForFigExport(graph) : graph)

  test(`${mode} save keeps inherited button properties live across two card edits`, async () => {
    const { open, original, firstId } = await savedCards()
    // These edits match what the card shows today. Only the assigned property stays pinned.
    original.actions[0].setProperties({ [original.title]: 'First' })
    original.actions[1].setProperties({ [original.show]: true })
    const edited = await open(await save(original.graph))
    edited.source.setProperties({ [edited.title]: 'Updated', [edited.show]: false })
    edited.graph.syncInstances(firstId)
    const expected = [
      ['First', false],
      ['Updated', true],
      ['Updated', false]
    ]
    expect(edited.values()).toEqual(expected)
    const reopened = await open(await save(edited.graph))
    expect(reopened.values()).toEqual(expected)
    reopened.source.setProperties({ [reopened.title]: 'Next', [reopened.show]: true })
    reopened.graph.syncInstances(firstId)
    expect(reopened.values()).toEqual([
      ['First', true],
      ['Next', true],
      ['Next', true]
    ])
  })

  test(`${mode} save lets a nested button change its own label again after a card edit`, async () => {
    const { open, original, firstId } = await savedCards()
    original.actions[0].setProperties({ [original.title]: 'Local' })
    const edited = await open(await save(original.graph))
    edited.source.setProperties({ [edited.title]: 'Updated' })
    edited.graph.syncInstances(firstId)
    edited.actions[0].setProperties({ [edited.title]: 'Again' })
    const expected = [
      ['Again', true],
      ['Updated', true],
      ['Updated', true]
    ]
    expect(edited.values()).toEqual(expected)
    const reopened = await open(await save(edited.graph))
    expect(reopened.values()).toEqual(expected)
  })

  test(`${mode} save keeps a nested variant's explicit properties when resetting the card`, async () => {
    const { open, original } = await savedCards('variant')
    original.actions[0].setProperties({ [original.title]: 'Local', [original.show]: false })
    const edited = await open(await save(original.graph))
    const expected = [
      ['Local', false],
      ['First', true],
      ['First', true]
    ]
    expect(edited.values()).toEqual(expected)
    const label = edited.actions[0].children[0]
    label.opacity = 0.25
    edited.cards[0].resetOverrides()
    expect(label.opacity).toBe(1)
    expect(edited.values()).toEqual(expected)
    const reopened = await open(await save(edited.graph))
    expect(reopened.values()).toEqual(expected)
  })

  test(`${mode} save retains explicit nested assignments through reset and a variant change`, async () => {
    const { open, original } = await savedCards()
    original.actions[0].setProperties({ [original.title]: 'First', [original.show]: true })
    original.actions[1].setProperties({ [original.title]: 'Local', [original.show]: false })
    for (const card of original.cards) card.resetOverrides()
    const edited = await open(await save(original.graph))
    for (const card of edited.cards) card.setProperties({ State: 'Second' })
    const expected = [
      ['First', true],
      ['Local', false],
      ['Second', false]
    ]
    expect(edited.values()).toEqual(expected)
    const reopened = await open(await save(edited.graph))
    expect(reopened.values()).toEqual(expected)
    for (const card of reopened.cards) card.setProperties({ State: 'First' })
    expect(reopened.values()).toEqual([
      ['First', true],
      ['Local', false],
      ['First', true]
    ])
  })
}
