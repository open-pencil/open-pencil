import { beforeAll, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { shaderOfEffect, shaderOfPaint } from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

import { FigmaAPI } from '#core/figma-api'

function api() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const rectangle = figma.createRectangle()
  const node = () => expectDefined(graph.getNode(rectangle.id), 'rectangle')
  return { graph, figma, rectangle, node }
}

/** Sets a value as a script does: untyped, checked at runtime. */
const assign = (target: object, field: string, value: unknown) => Reflect.set(target, field, value)

beforeAll(async () => {
  await new FigmaAPI(new SceneGraph()).importShaderById('openpencil.Aurora')
})

describe('figma.listAvailableShaders', () => {
  test('lists the shaders library’s components, each a fill or an effect', async () => {
    const shaders = await api().figma.listAvailableShaders()
    const aurora = expectDefined(shaders.find((shader) => shader.id === 'openpencil.Aurora'))
    expect(aurora).toMatchObject({ name: 'Aurora', type: 'fill', imported: true })
    expect(aurora.propertyDefinitions?.colorA).toMatchObject({
      type: 'COLOR',
      defaultValue: '#a533f8'
    })
    expect(aurora.propertyDefinitions?.center).toMatchObject({ type: 'POINT' })
    expect(shaders.find((shader) => shader.id === 'openpencil.WaveDistortion')?.type).toBe('effect')
  })
})

// Messages recorded on 2026-11-30 by running the same calls in live Figma.
describe('figma.importShaderById', () => {
  test('returns the shader an id names', async () => {
    expect(await api().figma.importShaderById('openpencil.Aurora')).toMatchObject({
      id: 'openpencil.Aurora',
      imported: true
    })
  })

  test('refuses an id no shader has, and anything but a string, as Figma does', async () => {
    const { figma } = api()
    expect(figma.importShaderById('nope')).rejects.toThrow(
      'Unknown shader id "nope". Expected an id from figma.listAvailableShaders().'
    )
    expect(Reflect.apply(figma.importShaderById, figma, [5])).rejects.toThrow(
      'in importShaderById: Property "importShaderById" failed validation: Expected string, received number'
    )
  })
})

describe('a shader paint', () => {
  test('fills a layer with the shader, read back by its id and properties', () => {
    const { rectangle, node } = api()
    assign(rectangle, 'fills', [
      { type: 'SHADER', id: 'openpencil.Aurora', properties: { speed: 2 }, opacity: 0.5 }
    ])
    expect(rectangle.fills).toMatchObject([
      {
        type: 'SHADER',
        id: 'openpencil.Aurora',
        properties: { speed: 2 },
        visible: true,
        opacity: 0.5,
        blendMode: 'NORMAL'
      }
    ])
    // Figma reads what each of a shader's properties is beside their values.
    expect(Reflect.get(rectangle.fills[0], 'propertyMetadata').colorA).toMatchObject({
      type: 'COLOR',
      defaultValue: '#a533f8'
    })
    const [paint] = node().fills
    expect(paint.type).toBe('IMAGE')
    expect(shaderOfPaint(node(), paint)?.preset).toEqual({
      components: [{ type: 'Aurora', props: { speed: 2 } }]
    })
  })

  test('set again, keeps its frame’s image, so its frame shows until the new one is drawn', () => {
    const { rectangle, node } = api()
    assign(rectangle, 'fills', [{ type: 'SHADER', id: 'openpencil.Aurora' }])
    const image = node().fills[0].imageHash
    assign(rectangle, 'fills', [
      { type: 'SHADER', id: 'openpencil.Aurora', properties: { speed: 3 } }
    ])
    expect(node().fills[0].imageHash).toBe(image)
  })

  test('strokes take shaders as fills do', () => {
    const { rectangle } = api()
    assign(rectangle, 'strokes', [{ type: 'SHADER', id: 'openpencil.Aurora' }])
    expect(rectangle.strokes).toEqual([expect.objectContaining({ id: 'openpencil.Aurora' })])
  })

  test('a stack of components goes in and comes out whole as openpencil.preset', () => {
    const { rectangle } = api()
    const preset = {
      components: [{ type: 'Aurora' }, { type: 'FilmGrain', props: { strength: 0.4 } }]
    }
    assign(rectangle, 'fills', [{ type: 'SHADER', id: 'openpencil.preset', properties: preset }])
    expect(rectangle.fills).toEqual([
      expect.objectContaining({ id: 'openpencil.preset', properties: preset })
    ])
  })

  // Recorded on 2026-11-30 in live Figma.
  test('refuses an unknown id, a missing id, a key paints do not have, and bad properties', () => {
    const { rectangle } = api()
    expect(() => assign(rectangle, 'fills', [{ type: 'SHADER', id: 'nope' }])).toThrow(
      'in set_fills: Invalid shader id "nope". Expected an id from figma.listAvailableShaders().'
    )
    expect(() => assign(rectangle, 'fills', [{ type: 'SHADER' }])).toThrow(
      'in set_fills: Property "fills" failed validation: Required value missing at [0].id'
    )
    expect(() => assign(rectangle, 'fills', [{ type: 'SHADER', id: 'nope', foo: 1 }])).toThrow(
      'Unrecognized key: "foo"'
    )
    expect(() =>
      assign(rectangle, 'fills', [{ type: 'SHADER', id: 'openpencil.Aurora', properties: 5 }])
    ).toThrow('Expected record, received number at [0].properties')
  })

  test('refuses a property its shader does not have, and an effect applied as a fill', () => {
    const { rectangle } = api()
    expect(() =>
      assign(rectangle, 'fills', [
        { type: 'SHADER', id: 'openpencil.Aurora', properties: { wobble: 1 } }
      ])
    ).toThrow('Shader "openpencil.Aurora" has no property "wobble"')
    expect(() => assign(rectangle, 'fills', [{ type: 'SHADER', id: 'openpencil.Blur' }])).toThrow(
      'Shader "openpencil.Blur" is an effect'
    )
  })

  test('a paint style refuses it, as it keeps no shader', () => {
    const { figma } = api()
    const style = figma.createPaintStyle()
    expect(() => assign(style, 'paints', [{ type: 'SHADER', id: 'openpencil.Aurora' }])).toThrow(
      'SHADER paints are not supported'
    )
  })
})

describe('a shader effect', () => {
  test('draws the layer through the shader, read back by its id', () => {
    const { rectangle, node } = api()
    assign(rectangle, 'effects', [
      { type: 'SHADER', id: 'openpencil.WaveDistortion', visible: true, properties: { speed: 2 } }
    ])
    expect(rectangle.effects).toMatchObject([
      { type: 'SHADER', id: 'openpencil.WaveDistortion', visible: true, properties: { speed: 2 } }
    ])
    const [effect] = node().effects
    expect(shaderOfEffect(node(), effect)?.preset).toEqual({
      components: [{ type: 'WaveDistortion', props: { speed: 2 } }]
    })
  })

  test('removing it leaves no shader behind', () => {
    const { rectangle, node } = api()
    assign(rectangle, 'effects', [{ type: 'SHADER', id: 'openpencil.Blur', visible: true }])
    assign(rectangle, 'effects', [])
    expect(node().pluginData.some((entry) => entry.key === 'shader')).toBe(false)
  })

  test('refuses a fill shader', () => {
    const { rectangle } = api()
    expect(() =>
      assign(rectangle, 'effects', [{ type: 'SHADER', id: 'openpencil.Aurora', visible: true }])
    ).toThrow('Shader "openpencil.Aurora" is a fill')
  })
})
