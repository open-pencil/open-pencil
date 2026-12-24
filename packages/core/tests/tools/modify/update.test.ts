import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { disposeCardEditors, nestedSlotCard } from '#core-tests/helpers/slot-card'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { updateNode } from '#core/tools/modify/update'

// Text edits need the text's font loaded, as in Figma; this file must not rely on another's.
beforeAll(() => registerTestFont())
afterEach(disposeCardEditors)

describe('update_node', () => {
  test('rotates and locks a layer', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const rect = figma.createRectangle()

    const result = await updateNode.execute(figma, { id: rect.id, rotation: 30, locked: true })

    expect(result).toEqual({ id: rect.id, updated: ['rotation', 'locked'] })
    expect(rect.rotation).toBeCloseTo(30)
    expect(rect.locked).toBe(true)
  })

  test('refits the group around a layer it skews', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const rect = figma.createRectangle()
    rect.resize(100, 100)
    const group = figma.group([rect], figma.currentPage)

    await updateNode.execute(figma, { id: rect.id, skew: 30 })

    expect(group.width).toBeCloseTo(150)
    expect(group.height).toBeCloseTo(86.6, 1)
  })

  test('refuses to skew a layer inside an instance, as it does to turn one', () => {
    const figma = new FigmaAPI(new SceneGraph())
    const component = figma.createComponent()
    component.appendChild(figma.createRectangle())
    const layer = component.createInstance().children[0]

    for (const change of [{ skew: 30 }, { rotation: 30 }]) {
      expect(() => updateNode.execute(figma, { id: layer.id, ...change })).toThrow(
        'cannot be overridden in an instance'
      )
    }
  })

  test('does not report a size it could not set on a layer inside an instance', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const component = figma.createComponent()
    const rect = figma.createRectangle()
    rect.resize(30, 30)
    component.appendChild(rect)
    const layer = component.createInstance().children[0]

    const result = await updateNode.execute(figma, { id: layer.id, width: 60, name: 'Badge' })

    expect(result).toEqual({ id: layer.id, updated: ['name'] })
    expect(layer.width).toBe(30)
  })

  // Figma 126: a resize to the size a layer has changes nothing; a new width fixes only the width.
  test('reports what a width-only resize changes on an auto layout frame', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const stack = figma.createFrame()
    stack.layoutMode = 'VERTICAL'
    stack.primaryAxisSizingMode = 'AUTO'
    stack.counterAxisSizingMode = 'AUTO'
    const item = figma.createRectangle()
    item.resize(40, 20)
    stack.appendChild(item)

    const same = await updateNode.execute(figma, { id: stack.id, width: stack.width })
    expect(same).toEqual({ id: stack.id, updated: [] })
    const wider = await updateNode.execute(figma, { id: stack.id, width: stack.width + 20 })

    expect(wider).toEqual({ id: stack.id, updated: ['size', 'layoutSizingHorizontal'] })
    expect([stack.layoutSizingHorizontal, stack.layoutSizingVertical]).toEqual(['FIXED', 'HUG'])
  })

  test('reports what a width-only resize changes on an auto-width text', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const text = figma.createText()
    text.characters = 'Label'

    const same = await updateNode.execute(figma, { id: text.id, width: text.width })
    expect(same).toEqual({ id: text.id, updated: [] })
    const wider = await updateNode.execute(figma, { id: text.id, width: text.width + 20 })

    expect(wider).toEqual({ id: text.id, updated: ['size', 'textAutoResize'] })
    expect(text.textAutoResize).toBe('HEIGHT')
  })
})

test('update_node writes to a layer named by the id it had before a slot edit', async () => {
  const { graph, figma, idOf } = await nestedSlotCard()
  const id = idOf('Second')
  figma.getNodeById(idOf('Default'))?.remove()
  expect(idOf('Second')).not.toBe(id)
  await updateNode.execute(figma, { id, skew: 10, font_size: 30, font_weight: 700 })
  expect(graph.getNode(idOf('Second'))).toMatchObject({ skew: 10, fontSize: 30, fontWeight: 700 })
})
