import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { updateNode } from '#core/tools/modify/update'

// Text edits need the text's font loaded, as in Figma; this file must not rely on another's.
beforeAll(() => registerTestFont())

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

  test('turns a layer out of the plane as CSS writes it, and lays it flat again', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const rect = figma.createRectangle()
    const layer = () => graph.getNode(rect.id)

    await updateNode.execute(figma, {
      id: rect.id,
      transform_3d: 'rotateY(45deg) translateZ(60px)',
      transform_origin: 'left center',
      backface_visible: false
    })
    expect(layer()).toMatchObject({
      transform3d: {
        type: 'FREEFORM',
        functions: [
          { type: 'ROTATE_Y', angle: 45 },
          { type: 'TRANSLATE_Z', offset: 60 }
        ],
        backfaceVisible: false
      },
      transformOrigin: { x: { unit: 'PERCENT', value: 0 }, y: { unit: 'PERCENT', value: 50 } }
    })

    await updateNode.execute(figma, {
      id: rect.id,
      transform_3d: 'none',
      transform_origin: 'center',
      backface_visible: true
    })
    expect(layer()).toMatchObject({ transform3d: null, transformOrigin: null })
  })

  test('sets the space of a frame a part at a time, and refuses it to a layer with none', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const frame = figma.createFrame()
    await updateNode.execute(figma, { id: frame.id, perspective: 800, preserve_3d: true })
    await updateNode.execute(figma, { id: frame.id, perspective_origin: 'left top' })
    expect(graph.getNode(frame.id)?.scene3d).toMatchObject({
      perspective: 800,
      perspectiveOrigin: { x: { unit: 'PERCENT', value: 0 }, y: { unit: 'PERCENT', value: 0 } },
      preserve3d: true
    })
    await updateNode.execute(figma, { id: frame.id, perspective: 'none', preserve_3d: false })
    expect(graph.getNode(frame.id)?.scene3d).toMatchObject({ perspective: -1, preserve3d: false })

    const rect = figma.createRectangle()
    const update = (fields: object) => () => updateNode.execute(figma, { id: rect.id, ...fields })
    expect(update({ perspective: 800 })).toThrow('no perspective')
    expect(update({ transform_3d: 'tilt(3)' })).toThrow('Cannot read transform_3d')
    expect(update({ transform_origin: 'somewhere' })).toThrow('Cannot read the origin')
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
