import { afterAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type Effect, type Fill } from '@open-pencil/scene-graph'
import { copyEffects } from '@open-pencil/scene-graph/copy'
import type { Size } from '@open-pencil/scene-graph/primitives'
import {
  shaderEffectFrame,
  shaderOfEffect,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { clipShaderEffectFrame, renderShaderEffectInput } from '#core/editor/shaders/input'
import { renderNodesToPixels } from '#core/io/formats/raster/render'

const ck = await getCanvasKit()
const renderers: SkiaRenderer[] = []
const renderer = () => {
  const made = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
  renderers.push(made)
  return made
}
const editors: { editor: Editor; renderer: SkiaRenderer }[] = []
// Each editor draws its waiting frames and lets go of its renderer, which measures text for every
// editor while attached, before the renderers are destroyed.
afterAll(async () => {
  for (const { editor, renderer } of editors) {
    await editor.settleShaderFrames()
    editor.removeCanvasRenderer(renderer)
  }
  for (const made of renderers) made.destroy()
})

const WAVE: ShaderPreset = { components: [{ type: 'WaveDistortion' }] }
const TWIRL: ShaderPreset = { components: [{ type: 'Twirl' }] }
const RED: Fill = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 1 },
  offset: { x: 0, y: 8 },
  radius: 0,
  spread: 0,
  visible: true
}

/** The RGBA of the pixel at `x`, `y` of an encoded image. */
function pixelAt(bytes: Uint8Array, x: number, y: number): number[] {
  const image = expectDefined(ck.MakeImageFromEncoded(bytes), 'image')
  try {
    const pixels = expectDefined(
      image.readPixels(x, y, {
        width: 1,
        height: 1,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'pixels'
    )
    return [...pixels]
  } finally {
    image.delete()
  }
}

/** A solid PNG of `size`, as a rasterizer would return a frame. */
function solidPNG(size: Size, color: [number, number, number]): Uint8Array {
  const surface = expectDefined(ck.MakeSurface(size.width, size.height), 'surface')
  try {
    surface.getCanvas().clear(ck.Color(...color, 1))
    const image = surface.makeImageSnapshot()
    const bytes = expectDefined(image.encodeToBytes(), 'png')
    image.delete()
    return bytes
  } finally {
    surface.delete()
  }
}

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, {
    name: 'Card',
    x: 30,
    y: 10,
    rotation: 30,
    width: 40,
    height: 20,
    opacity: 0.5,
    fills: [RED],
    effects: [SHADOW]
  })
  const child = graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10, fills: [RED] })
  const editor = createEditor({ graph })
  const attached = renderer()
  editor.setCanvasKit(ck, attached)
  editors.push({ editor, renderer: attached })
  const drawn: { preset: ShaderPreset; size: Size; input?: Uint8Array }[] = []
  editor.setShaderRasterizer({
    render: (preset, size, input) => {
      drawn.push({ preset, size, input })
      return Promise.resolve(solidPNG(size, [0, 0, 255]))
    }
  })
  const read = () => expectDefined(editor.graph.getNode(frame.id), 'card')
  return { editor, id: frame.id, childId: child.id, drawn, read }
}

describe('shader effects', () => {
  test('an effect becomes a shader effect with its preset as one undo step', () => {
    const { editor, id, read } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    const [effect] = read().effects
    expect(effect).toMatchObject({ type: 'SHADER', visible: true })
    expect(shaderOfEffect(read(), effect)?.preset).toEqual(WAVE)

    editor.setShaderEffect([id], 0, TWIRL)
    expect(read().effects[0].shader).toEqual(effect.shader)
    expect(shaderOfEffect(read(), read().effects[0])?.preset).toEqual(TWIRL)

    editor.undoAction()
    editor.undoAction()
    expect(read().effects).toEqual([SHADOW])
  })

  test('a layer draws through each of its Shader effects in turn, into the last one’s frame', async () => {
    const { editor, id, drawn, read } = setup()
    editor.updateNodeWithUndo(id, { effects: [SHADOW, SHADOW, SHADOW] })
    editor.setShaderEffect([id], 1, WAVE)
    editor.setShaderEffect([id], 2, TWIRL)
    await editor.settleShaderFrames()

    expect(drawn.map(({ preset }) => preset)).toEqual([
      { components: [...WAVE.components, ...TWIRL.components] }
    ])
    const [wave, twirl] = read()
      .effects.slice(1)
      .map((effect) => expectDefined(shaderOfEffect(read(), effect), 'shader'))
    expect(wave.preset).toEqual(WAVE)
    expect(twirl.preset).toEqual(TWIRL)
    expect(shaderEffectFrame(read())?.imageHash).toBe(twirl.image)
    expect(editor.graph.images.has(twirl.image)).toBe(true)

    // Hidden, the last one leaves the frame to the one before, drawn without it.
    editor.updateNodeWithUndo(id, {
      effects: read().effects.map((effect, index) =>
        index === 2 ? { ...effect, visible: false } : effect
      )
    })
    await editor.settleShaderFrames()
    expect(drawn.at(-1)?.preset).toEqual(WAVE)
    expect(shaderEffectFrame(read())?.imageHash).toBe(wave.image)
  })

  test('a preset of several shaders becomes one Shader effect each', () => {
    const { editor, id, read } = setup()
    editor.setShaderEffects([id], [WAVE, TWIRL])

    const effects = read().effects
    expect(effects.map((effect) => effect.type)).toEqual(['DROP_SHADOW', 'SHADER', 'SHADER'])
    const presets = effects.map((effect) => shaderOfEffect(read(), effect)?.preset)
    expect(presets).toEqual([undefined, WAVE, TWIRL])

    editor.undoAction()
    expect(read().effects).toEqual([SHADOW])
  })

  test('fewer shaders leave the first Shader effects their images, and remove the rest with their variables', () => {
    const { editor, id, read } = setup()
    editor.setShaderEffects([id], [WAVE, TWIRL])
    editor.updateNodeWithUndo(id, {
      effects: [...read().effects.slice(1), SHADOW],
      boundVariables: {
        'effects/1/radius': 'twirl-radius',
        'effects/2/color': 'shadow-color',
        'effects/2/radius': 'shadow-radius'
      },
      variableBindingScales: { 'effects/1/radius': 3, 'effects/2/radius': 2 }
    })
    const first = expectDefined(shaderOfEffect(read(), read().effects[0]), 'first').image

    editor.setShaderEffects([id], [TWIRL])

    expect(read().effects.map((effect) => effect.type)).toEqual(['SHADER', 'DROP_SHADOW'])
    const kept = expectDefined(shaderOfEffect(read(), read().effects[0]), 'kept')
    expect(kept).toMatchObject({ image: first, preset: TWIRL })
    expect(read().boundVariables).toEqual({
      'effects/1/color': 'shadow-color',
      'effects/1/radius': 'shadow-radius'
    })
    expect(read().variableBindingScales).toEqual({ 'effects/1/radius': 2 })
  })

  test('shaders split from a hidden Shader effect stay hidden', () => {
    const { editor, id, read } = setup()
    editor.setShaderEffect([id], 0, { components: [...WAVE.components, ...TWIRL.components] })
    editor.updateNodeWithUndo(id, { effects: [{ ...read().effects[0], visible: false }] })

    editor.setShaderEffects([id], [WAVE, TWIRL])

    expect(read().effects.map((effect) => effect.visible)).toEqual([false, false])
  })

  test('settling waits for a frame whose drawing has started', async () => {
    const { editor, id, read } = setup()
    // The render starts, and finishes only when `finish` is called.
    let finish: (() => void) | undefined
    const rendering = new Promise<void>((started) => {
      editor.setShaderRasterizer({
        render: (_preset, size) =>
          new Promise((resolve) => {
            finish = () => resolve(solidPNG(size, [0, 0, 255]))
            started()
          })
      })
    })
    editor.setShaderEffect([id], 0, WAVE)
    await rendering

    let done = false
    const settled = (async () => {
      await editor.settleShaderFrames()
      done = true
    })()
    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
    expect(done).toBe(false)
    finish?.()
    await settled

    const shader = expectDefined(shaderOfEffect(read(), read().effects[0]), 'shader')
    expect(editor.graph.images.has(shader.image)).toBe(true)
  })

  test('takes in the layer upright, opaque, without its shadow, at the frame’s size', async () => {
    const { editor, id, drawn } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    await editor.settleShaderFrames()

    expect(drawn).toHaveLength(1)
    const [{ preset, size, input }] = drawn
    expect(preset).toEqual(WAVE)
    expect(size).toEqual({ width: 80, height: 40 })
    const bytes = expectDefined(input, 'input')
    expect(pixelAt(bytes, 79, 39)).toEqual([255, 0, 0, 255])
    expect(pixelAt(bytes, 0, 0)).toEqual([255, 0, 0, 255])
  })

  test('draws again when the layer’s content changes, not when it moves', async () => {
    const { editor, id, childId, drawn } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    await editor.settleShaderFrames()

    editor.graph.updateNode(id, { x: 90, rotation: 0, opacity: 1 })
    await editor.settleShaderFrames()
    expect(drawn).toHaveLength(1)

    editor.graph.updateNode(childId, { fills: [{ ...RED, color: { r: 0, g: 1, b: 0, a: 1 } }] })
    await editor.settleShaderFrames()
    expect(drawn).toHaveLength(2)
  })

  test('the input leaves out a drop shadow that falls inside the layer’s box', async () => {
    const { editor, id, drawn } = setup()
    // Without a fill, the child's shadow would show inside the box, 8 pixels below the child.
    editor.graph.updateNode(id, { fills: [], effects: [SHADOW, { ...SHADOW, type: 'LAYER_BLUR' }] })
    editor.setShaderEffect([id], 1, WAVE)
    await editor.settleShaderFrames()

    expect(editor.graph.getNode(id)?.effects[0]).toEqual(SHADOW)
    const bytes = expectDefined(drawn.at(-1)?.input, 'input')
    expect(pixelAt(bytes, 10, 10)).toEqual([255, 0, 0, 255])
    expect(pixelAt(bytes, 10, 30)[3]).toBe(0)
  })

  test('a copy of the layer draws its frame under an image of its own', async () => {
    const { editor, id, read } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    await editor.settleShaderFrames()
    const original = read()
    const image = expectDefined(original.effects[0].shader).image
    // A copy shows the same shader entries and image until its content changes.
    const copy = editor.graph.createNode('FRAME', expectDefined(original.parentId), {
      width: original.width,
      height: original.height,
      fills: [RED],
      effects: copyEffects(original.effects),
      pluginData: structuredClone(original.pluginData)
    })
    editor.graph.updateNode(copy.id, { fills: [{ ...RED, color: { r: 0, g: 1, b: 0, a: 1 } }] })
    await editor.settleShaderFrames()

    const copied = expectDefined(editor.graph.getNode(copy.id))
    const own = expectDefined(copied.effects[0].shader).image
    expect(own).not.toBe(image)
    expect(shaderOfEffect(copied, copied.effects[0])?.preset).toEqual(WAVE)
    expect(editor.graph.images.has(own)).toBe(true)
    expect(read().effects[0].shader?.image).toBe(image)
    expect(shaderOfEffect(read(), read().effects[0])).not.toBeNull()
  })

  test('a copy made before its edited original redraws draws a frame of its own', async () => {
    const { editor, id, read, drawn } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    await editor.settleShaderFrames()
    const GREEN: Fill = { ...RED, color: { r: 0, g: 1, b: 0, a: 1 } }
    editor.graph.updateNode(id, { fills: [GREEN] })
    const original = read()
    const copy = editor.graph.createNode('FRAME', expectDefined(original.parentId), {
      width: original.width,
      height: original.height,
      fills: [GREEN],
      effects: copyEffects(original.effects),
      pluginData: structuredClone(original.pluginData)
    })
    await editor.settleShaderFrames()

    expect(drawn).toHaveLength(3)
    const copied = expectDefined(editor.graph.getNode(copy.id))
    expect(copied.effects[0].shader?.image).not.toBe(read().effects[0].shader?.image)
    expect(pixelAt(expectDefined(drawn[2].input, 'input'), 0, 0)).toEqual([0, 255, 0, 255])
  })

  test('the input leaves out the Shader effect itself', () => {
    const { editor, id } = setup()
    editor.setShaderEffect([id], 0, WAVE)
    const image = expectDefined(editor.graph.getNode(id)?.effects[0].shader).image
    editor.graph.images.set(image, solidPNG({ width: 80, height: 40 }, [0, 0, 255]))
    const bytes = expectDefined(
      renderShaderEffectInput(renderer(), editor.graph, id, { width: 80, height: 40 })
    )
    expect(pixelAt(bytes, 40, 20)).toEqual([255, 0, 0, 255])
  })
})

describe('drawing a shader effect', () => {
  test('its frame stands in for the layer and its children, with the shadow around it', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const effect: Effect = {
      ...SHADOW,
      type: 'SHADER',
      color: { r: 0, g: 0, b: 0, a: 0 },
      offset: { x: 0, y: 0 },
      shader: { image: 'frame' }
    }
    const card = graph.createNode('FRAME', page, {
      width: 40,
      height: 20,
      fills: [RED],
      effects: [SHADOW, effect],
      clipsContent: false
    })
    graph.createNode('RECTANGLE', card.id, { width: 10, height: 10, fills: [RED] })
    graph.images.set('frame', solidPNG({ width: 80, height: 40 }, [0, 0, 255]))
    const pixels = expectDefined(
      renderNodesToPixels(ck, renderer(), graph, page, [card.id], { scale: 1 })
    )
    const at = (x: number, y: number) => {
      const offset = (y * pixels.width + x) * 4
      return Array.from(pixels.data.subarray(offset, offset + 4))
    }
    expect(at(5, 5)).toEqual([0, 0, 255, 255])
    expect(at(20, 10)).toEqual([0, 0, 255, 255])
    // The drop shadow still falls 8 pixels below the layer.
    expect(at(20, 25)).toEqual([0, 0, 0, 255])
  })

  test('without a frame drawn yet, the layer draws as it is', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const card = graph.createNode('RECTANGLE', page, {
      width: 40,
      height: 20,
      fills: [RED],
      effects: [
        {
          ...SHADOW,
          type: 'SHADER',
          color: { r: 0, g: 0, b: 0, a: 0 },
          offset: { x: 0, y: 0 },
          shader: { image: 'missing' }
        }
      ]
    })
    const pixels = expectDefined(
      renderNodesToPixels(ck, renderer(), graph, page, [card.id], { scale: 1 })
    )
    expect(Array.from(pixels.data.subarray(0, 4))).toEqual([255, 0, 0, 255])
  })
})

describe('a Shader effect frame within its layer’s shape', () => {
  const BLUE: [number, number, number] = [0, 0, 255]

  test('an ellipse’s frame is see-through outside it, inside it where it has no fill', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const ellipse = graph.createNode('ELLIPSE', page, { width: 40, height: 40, fills: [] })

    const frame = clipShaderEffectFrame(
      renderer(),
      graph,
      ellipse.id,
      solidPNG({ width: 80, height: 80 }, BLUE)
    )

    expect(pixelAt(frame, 4, 4)[3]).toBe(0)
    expect(pixelAt(frame, 40, 40)).toEqual([0, 0, 255, 255])
  })

  test('a group’s frame shows only where its children are', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const group = graph.createNode('GROUP', page, { width: 40, height: 20 })
    graph.createNode('RECTANGLE', group.id, { width: 10, height: 20, fills: [RED] })
    graph.createNode('RECTANGLE', group.id, { x: 30, width: 10, height: 20, fills: [RED] })

    const frame = clipShaderEffectFrame(
      renderer(),
      graph,
      group.id,
      solidPNG({ width: 80, height: 40 }, BLUE)
    )

    expect(pixelAt(frame, 10, 20)).toEqual([0, 0, 255, 255])
    expect(pixelAt(frame, 40, 20)[3]).toBe(0)
    expect(pixelAt(frame, 70, 20)).toEqual([0, 0, 255, 255])
  })

  test('a frame’s shows within its rounded corners, its children’s shapes left out', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const card = graph.createNode('FRAME', page, {
      width: 40,
      height: 40,
      fills: [],
      cornerRadius: 16,
      topLeftRadius: 16,
      topRightRadius: 16,
      bottomRightRadius: 16,
      bottomLeftRadius: 16
    })
    graph.createNode('ELLIPSE', card.id, { x: 10, y: 10, width: 20, height: 20, fills: [RED] })

    const frame = clipShaderEffectFrame(
      renderer(),
      graph,
      card.id,
      solidPNG({ width: 80, height: 80 }, BLUE)
    )

    expect(pixelAt(frame, 2, 2)[3]).toBe(0)
    expect(pixelAt(frame, 40, 4)).toEqual([0, 0, 255, 255])
  })

  test('a stroked path’s frame shows along every stroke, its widest included', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const stroke = (weight: number) => ({ ...RED, weight, align: 'CENTER' as const })
    const path = graph.createNode('VECTOR', page, {
      width: 40,
      height: 20,
      fills: [],
      strokes: [stroke(2), stroke(10)],
      vectorNetwork: {
        vertices: [
          { x: 0, y: 10 },
          { x: 40, y: 10 }
        ],
        segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
        regions: []
      }
    })

    const frame = clipShaderEffectFrame(
      renderer(),
      graph,
      path.id,
      solidPNG({ width: 80, height: 40 }, BLUE)
    )

    // 4 px below the path: within the 10 px stroke, past the 2 px one.
    expect(pixelAt(frame, 40, 28)).toEqual([0, 0, 255, 255])
    expect(pixelAt(frame, 40, 38)[3]).toBe(0)
  })

  test('a layer filling its box keeps the frame as drawn', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const card = graph.createNode('RECTANGLE', page, { width: 40, height: 20, fills: [RED] })
    const drawn = solidPNG({ width: 80, height: 40 }, BLUE)

    expect(clipShaderEffectFrame(renderer(), graph, card.id, drawn)).toBe(drawn)
  })

  test('the editor stores an ellipse’s frame within the ellipse', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const ellipse = graph.createNode('ELLIPSE', page, {
      width: 40,
      height: 40,
      fills: [RED],
      effects: [{ ...SHADOW, type: 'LAYER_BLUR', radius: 4 }]
    })
    const editor = createEditor({ graph })
    const attached = renderer()
    editor.setCanvasKit(ck, attached)
    editors.push({ editor, renderer: attached })
    editor.setShaderRasterizer({ render: (_preset, size) => Promise.resolve(solidPNG(size, BLUE)) })

    editor.setShaderEffect([ellipse.id], 0, WAVE)
    await editor.settleShaderFrames()

    const node = expectDefined(editor.graph.getNode(ellipse.id), 'ellipse')
    const image = expectDefined(shaderOfEffect(node, node.effects[0])?.image, 'image')
    const frame = expectDefined(editor.graph.images.get(image), 'frame')
    expect(pixelAt(frame, 4, 4)[3]).toBe(0)
    expect(pixelAt(frame, 40, 40)).toEqual([0, 0, 255, 255])
  })
})
