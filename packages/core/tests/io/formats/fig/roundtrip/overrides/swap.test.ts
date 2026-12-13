import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

beforeAll(async () => {
  await initCodec()
})

for (const mode of ['regular', 'full']) {
  test(`${mode} save keeps nested icon choices and their layers in sync`, async () => {
    const graph = new SceneGraph()
    const api = new FigmaAPI(graph)
    const icon = (name: string, count: number) => {
      const component = api.createComponent()
      component.name = name
      for (let i = 0; i < count; i++) component.appendChild(api.createRectangle())
      return component
    }
    const single = icon('Single', 1)
    const double = icon('Double', 2)
    const triple = icon('Triple', 3)
    const button = api.createComponent()
    const key = button.addComponentProperty('Icon', 'INSTANCE_SWAP', single.id)
    const glyph = single.createInstance()
    button.appendChild(glyph)
    glyph.componentPropertyReferences = { mainComponent: key }
    const card = api.createComponent()
    const action = button.createInstance()
    card.appendChild(action)
    action.setProperties({ [key]: double.id })
    card.name = 'State=First'
    const other = api.createComponent()
    other.name = 'State=Second'
    other.appendChild(button.createInstance())
    api.combineAsVariants([card, other], api.currentPage)
    const ids = Array.from({ length: 4 }, () => card.createInstance().id)

    const open = async (data: Uint8Array) => {
      const scene = await parseFigFile(data.slice().buffer)
      const figma = new FigmaAPI(scene)
      const cards = ids.map((id) => figma.wrapNode(id) as FigmaInstanceNode)
      const buttons = cards.map((node) => node.children[0] as FigmaInstanceNode)
      const source = figma.wrapNode(action.id) as FigmaInstanceNode
      const property = expectDefined(Object.keys(source.componentProperties)[0])
      const check = (inherited: string) => {
        expect(
          buttons.map((b) => {
            const child = b.children[0] as FigmaInstanceNode
            return [
              b.componentProperties[property].value,
              child.mainComponent?.id,
              child.children.length
            ]
          })
        ).toEqual([
          [double.id, double.id, 2],
          [triple.id, triple.id, 3],
          [single.id, single.id, 1],
          [inherited, inherited, inherited === single.id ? 1 : 2]
        ])
      }
      const change = (id: string) => {
        source.setProperties({ [property]: id })
        scene.syncInstances(card.id)
      }
      const save = () => exportFigFile(mode === 'full' ? cloneSceneGraphForFigExport(scene) : scene)
      return { buttons, cards, property, check, change, save }
    }
    const original = await open(await exportFigFile(graph))
    original.buttons[0].setProperties({ [original.property]: double.id })
    original.buttons[1].setProperties({ [original.property]: triple.id })
    original.buttons[2].setProperties({ [original.property]: single.id })
    original.check(double.id)
    original.change(single.id)
    original.check(single.id)
    const edited = await open(await original.save())
    edited.check(single.id)
    for (const copy of edited.cards) copy.resetOverrides()
    edited.check(single.id)
    const reopened = await open(await edited.save())
    reopened.check(single.id)
    reopened.change(double.id)
    reopened.check(double.id)
    for (const copy of reopened.cards) copy.setProperties({ State: 'Second' })
    reopened.check(single.id)
    for (const copy of reopened.cards) copy.setProperties({ State: 'First' })
    reopened.check(double.id)
    reopened.buttons[0].setProperties({ [reopened.property]: triple.id })
    const again = await open(await reopened.save())
    const changed = again.buttons[0]
    expect(changed.componentProperties[again.property].value).toBe(triple.id)
    expect((changed.children[0] as FigmaInstanceNode).mainComponent?.id).toBe(triple.id)
    expect(changed.children[0].children).toHaveLength(3)
  })
}
