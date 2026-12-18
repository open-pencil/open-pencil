import { describe, expect, test } from 'bun:test'

import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { stillContentKey } from '@open-pencil/scene-graph/paints'
import { OPEN_PENCIL_PLUGIN_DATA, pluginDataEntry } from '@open-pencil/scene-graph/plugin-data'
import {
  AROUND_SHADER_FRAME,
  createShaderPaint,
  isShaderFrameCurrent,
  readShaderPaints,
  SHADER_EFFECT_INPUT,
  shaderOfPaint,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

const AURORA: ShaderPreset = {
  components: [{ type: 'Aurora', props: { colorA: '#7c3aed' } }]
}
const SWIRL: ShaderPreset = { components: [{ type: 'Swirl' }] }

function rectangle() {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 100,
    height: 50
  })
  return { graph, node }
}

describe('shader paints', () => {
  test('an image paint draws the shader whose frame it shows', () => {
    const { graph, node } = rectangle()
    const { paint, shader } = createShaderPaint(AURORA)
    graph.updateNode(node.id, {
      fills: [paint],
      pluginData: withShaderPaints(node, [paint], [shader])
    })
    const stored = graph.getNode(node.id)
    if (!stored) throw new Error('missing node')

    expect(shaderOfPaint(stored, paint)?.preset).toEqual(AURORA)
    expect(shaderOfPaint(stored, { ...paint, imageHash: 'other' })).toBeNull()
  })

  test('keeps the entry with its paint when fills are reordered', () => {
    const { graph, node } = rectangle()
    const aurora = createShaderPaint(AURORA)
    const swirl = createShaderPaint(SWIRL)
    const fills = [aurora.paint, swirl.paint]
    graph.updateNode(node.id, {
      fills,
      pluginData: withShaderPaints(node, fills, [aurora.shader, swirl.shader])
    })
    const stored = graph.getNode(node.id)
    if (!stored) throw new Error('missing node')

    expect(shaderOfPaint(stored, swirl.paint)?.preset).toEqual(SWIRL)
    expect(shaderOfPaint(stored, aurora.paint)?.preset).toEqual(AURORA)
  })

  test('drops shaders no paint shows any more', () => {
    const { node } = rectangle()
    const aurora = createShaderPaint(AURORA)
    const swirl = createShaderPaint(SWIRL)
    const both = {
      ...node,
      pluginData: withShaderPaints(node, [aurora.paint, swirl.paint], [aurora.shader, swirl.shader])
    }

    const kept = withShaderPaints(both, [swirl.paint])

    expect(readShaderPaints({ pluginData: kept }).map((shader) => shader.preset)).toEqual([SWIRL])
  })

  test('ignores an entry that is not a shader', () => {
    const entry = pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.shader, {
      image: 'abc',
      preset: AURORA
    })

    expect(
      readShaderPaints({
        pluginData: [{ ...entry, value: '{"image":"abc","preset":{"components":[]}}' }]
      })
    ).toEqual([])
    expect(readShaderPaints({ pluginData: [entry] })).toHaveLength(1)
  })

  test('a frame drawn for another preset is not current', () => {
    const { shader } = createShaderPaint(SWIRL)
    const drawnForAurora = {
      ...shader,
      frame: { width: 100, height: 50, preset: stillContentKey(AURORA) }
    }

    expect(isShaderFrameCurrent(drawnForAurora, { width: 100, height: 50 })).toBe(false)
  })

  test('a frame is current for the size it was rendered at', () => {
    const { shader } = createShaderPaint(AURORA)

    expect(isShaderFrameCurrent(shader, { width: 100, height: 50 })).toBe(false)
    const rendered = {
      ...shader,
      frame: { width: 100, height: 50, preset: stillContentKey(AURORA) }
    }
    expect(isShaderFrameCurrent(rendered, { width: 100.2, height: 50 })).toBe(true)
    expect(isShaderFrameCurrent(rendered, { width: 120, height: 50 })).toBe(false)
  })
})

test('a Shader effect either takes in each other effect or draws it around its frame', () => {
  // Typed as a record so a new effect type fails to compile until it is placed.
  const types: Record<Exclude<Effect['type'], 'SHADER'>, true> = {
    DROP_SHADOW: true,
    INNER_SHADOW: true,
    LAYER_BLUR: true,
    BACKGROUND_BLUR: true,
    FOREGROUND_BLUR: true,
    GLASS: true,
    NOISE: true,
    TEXTURE: true
  }
  for (const type of Object.keys(types) as Effect['type'][])
    expect([type, SHADER_EFFECT_INPUT.has(type) !== AROUND_SHADER_FRAME.has(type)]).toEqual([
      type,
      true
    ])
})
