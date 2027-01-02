import type { Effect, SceneGraph } from '@open-pencil/scene-graph'
import { stillContentKey } from '@open-pencil/scene-graph/paints'
import { createShaderEffect, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { solid } from '@open-pencil/test-support/paints'

const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 12, y: 12 },
  radius: 0,
  spread: 0,
  visible: true
}

const CARD = { x: 120, y: 120, size: 160 }

/** An orange top half over a blue bottom half, unlike the red layer it stands in for. */
async function twoBandFrame(): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(32, 32)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cannot create frame fixture canvas')
  context.fillStyle = '#f97316'
  context.fillRect(0, 0, 32, 16)
  context.fillStyle = '#2563eb'
  context.fillRect(0, 16, 32, 16)
  return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
}

/**
 * A red card drawn through a Shader effect behind a drop shadow, its frame saved with the document
 * at the card's size, so none is drawn again. Returns points over the frame's two bands and over
 * the shadow past the card's right edge.
 */
export async function createShaderEffectCardScene(graph: SceneGraph, pageId: string) {
  const preset = { components: [{ type: 'WaveDistortion' }] }
  const { effect, shader } = createShaderEffect(preset)
  const effects = [SHADOW, effect]
  const saved = {
    ...shader,
    frame: { width: CARD.size, height: CARD.size, preset: stillContentKey(preset) }
  }
  graph.images.set(shader.image, await twoBandFrame())
  graph.createNode('RECTANGLE', pageId, {
    name: 'Card',
    x: CARD.x,
    y: CARD.y,
    width: CARD.size,
    height: CARD.size,
    fills: [solid(1, 0, 0)],
    effects,
    pluginData: withShaderPaints({ pluginData: [] }, [], [saved], effects)
  })
  const middle = CARD.x + CARD.size / 2
  return {
    top: { x: middle, y: CARD.y + 20 },
    bottom: { x: middle, y: CARD.y + CARD.size - 20 },
    shadow: { x: CARD.x + CARD.size + 5, y: middle }
  }
}

const PAIR = { x: 120, y: 120, card: 70, gap: 40, radius: 16 }

/**
 * Two rounded red cards in a group drawn through a Shader effect, with no frame drawn yet: the
 * editor draws it, within the cards. Returns points over each card, in the gap between them, inside
 * the left card's top-left corner but outside its rounding, and on the canvas above the group.
 */
export function createShaderEffectGroupScene(graph: SceneGraph, pageId: string) {
  const { effect, shader } = createShaderEffect({ components: [{ type: 'WaveDistortion' }] })
  const width = PAIR.card * 2 + PAIR.gap
  const group = graph.createNode('GROUP', pageId, {
    name: 'Pair',
    x: PAIR.x,
    y: PAIR.y,
    width,
    height: PAIR.card,
    effects: [effect],
    pluginData: withShaderPaints({ pluginData: [] }, [], [shader], [effect])
  })
  for (const x of [0, PAIR.card + PAIR.gap])
    graph.createNode('RECTANGLE', group.id, {
      x,
      width: PAIR.card,
      height: PAIR.card,
      cornerRadius: PAIR.radius,
      fills: [solid(1, 0, 0)]
    })
  const middle = PAIR.y + PAIR.card / 2
  return {
    left: { x: PAIR.x + PAIR.card / 2, y: middle },
    right: { x: PAIR.x + width - PAIR.card / 2, y: middle },
    gap: { x: PAIR.x + width / 2, y: middle },
    corner: { x: PAIR.x + 2, y: PAIR.y + 2 },
    canvas: { x: PAIR.x + width / 2, y: PAIR.y - 20 }
  }
}

/** Two layers showing one stored image, as copies of a layer with a shader do. */
export async function createSharedImageScene(graph: SceneGraph, pageId: string) {
  const hash = 'shared-shader-image'
  graph.images.set(hash, await twoBandFrame())
  const layer = (name: string, x: number) =>
    graph.createNode('RECTANGLE', pageId, {
      name,
      x,
      y: 40,
      width: 100,
      height: 100,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          imageHash: hash,
          imageScaleMode: 'FILL',
          opacity: 1,
          visible: true
        }
      ]
    }).id
  return {
    hash,
    first: layer('First', 40),
    second: layer('Second', 180),
    // In the stored image's top band, at each layer's middle.
    probes: [
      { x: 90, y: 65 },
      { x: 230, y: 65 }
    ]
  }
}
