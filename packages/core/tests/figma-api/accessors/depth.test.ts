import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { FigmaAPI } from '#core/figma-api'

const api = () => new FigmaAPI(new SceneGraph())

const TURN = { type: 'FIXED_ORDER', translateZ: 5, rotateX: 0, rotateY: 30, rotateZ: 0 } as const
const CENTRE = { x: { unit: 'PERCENT', value: 50 }, y: { unit: 'PERCENT', value: 50 } } as const
const HINGE = { x: { unit: 'PIXELS', value: 0 }, y: { unit: 'PERCENT', value: 50 } } as const

// Measured with the same scripts in Figma's plugin API.
describe('a layer transform in 3D', () => {
  test('is none until set, and fills in the settings left out', () => {
    const layer = api().createRectangle()
    expect(layer.transform3d).toEqual({ type: 'NONE' })
    expect(layer.transformOrigin).toEqual(CENTRE)
    layer.transform3d = TURN
    layer.transformOrigin = HINGE
    expect(layer.transform3d).toEqual({ ...TURN, backfaceVisible: true, visible: true })
    expect(layer.transformOrigin).toEqual(HINGE)
    layer.transform3d = { type: 'NONE' }
    expect(layer.transform3d).toEqual({ type: 'NONE' })
  })

  test('leaves the layer its place and size', () => {
    const layer = api().createRectangle()
    const before = [layer.x, layer.y, layer.width, layer.height, layer.absoluteBoundingBox]
    layer.transform3d = TURN
    expect([layer.x, layer.y, layer.width, layer.height, layer.absoluteBoundingBox]).toEqual(before)
  })

  test('refuses what Figma refuses, in its words', () => {
    const layer = api().createRectangle()
    const message = (problem: string) =>
      `in set_transform3d: Property "transform3d" failed validation: ${problem}`
    expect(() => (layer.transform3d = { type: 'FREEFORM', backfaceVisible: true })).toThrow(
      message('Expected .type to be one of the following: NONE, FIXED_ORDER')
    )
    expect(() =>
      Object.assign(layer, { transform3d: { type: 'FIXED_ORDER', rotateX: 1 } })
    ).toThrow(
      message(
        'Required value missing at .translateZ\nRequired value missing at .rotateY\nRequired value missing at .rotateZ'
      )
    )
    expect(() => (layer.transform3d = { ...TURN, rotateX: Number.NaN })).toThrow(
      message('Expected number, received NaN at .rotateX')
    )
    expect(() =>
      Object.assign(layer, { transformOrigin: { ...CENTRE, x: { unit: 'EM', value: 1 } } })
    ).toThrow(
      'in set_transformOrigin: Property "transformOrigin" failed validation: Invalid option: expected one of "PERCENT"|"PIXELS" at .x.unit'
    )
  })

  test('is a member of the layers Figma gives one', () => {
    const figma = api()
    expect('transform3d' in figma.createText()).toBe(true)
    expect('transform3d' in figma.createSection()).toBe(false)
    expect('scene3d' in figma.createRectangle()).toBe(false)
    expect('scene3d' in figma.createFrame()).toBe(true)
  })
})

describe('a scene', () => {
  test('reads null without perspective or a shared space, unless it is turned off', () => {
    const frame = api().createFrame()
    expect(frame.scene3d).toBeNull()
    frame.scene3d = { perspective: 800, preserve3d: true }
    expect(frame.scene3d).toEqual({ perspective: 800, preserve3d: true, visible: true })
    frame.scene3d = { perspective: -1, preserve3d: false }
    expect(frame.scene3d).toBeNull()
    frame.scene3d = { perspective: -1, preserve3d: false, visible: false }
    expect(frame.scene3d).toEqual({ perspective: -1, preserve3d: false, visible: false })
  })

  test('is inherited by an instance until it sets its own, which a later edit keeps', () => {
    const figma = api()
    const component = figma.createComponent()
    component.scene3d = { perspective: 800, preserve3d: false }
    component.transform3d = TURN
    const inherits = component.createInstance()
    const own = component.createInstance()
    expect(own.transform3d).toEqual(component.transform3d)
    own.scene3d = null
    own.transform3d = { type: 'NONE' }
    component.scene3d = { perspective: 300, preserve3d: false }
    component.transform3d = { ...TURN, rotateY: 60 }
    expect(inherits.scene3d?.perspective).toBe(300)
    expect(inherits.transform3d).toMatchObject({ rotateY: 60 })
    expect(own.scene3d).toBeNull()
    expect(own.transform3d).toEqual({ type: 'NONE' })
    // Figma lists none of the three among an instance's overrides.
    expect(own.overrides?.flatMap(({ overriddenFields }) => overriddenFields)).toEqual([])
  })
})
