import type { Effect, SceneGraph } from '@open-pencil/scene-graph'
import { stillContentKey } from '@open-pencil/scene-graph/paints'
import { createShaderEffect, withShaderPaints } from '@open-pencil/scene-graph/shaders'

import { solid } from '../paints'

const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 12, y: 12 },
  radius: 0,
  spread: 0,
  visible: true
}

const CARD = { x: 120, y: 120, size: 160, radius: 40 }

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
 * A rounded red card drawn through a Shader effect behind a drop shadow, its frame saved with the
 * document at the card's size, so none is drawn again. Returns points over the frame's two bands,
 * over the shadow past the card's right edge, inside the card's top-left corner but outside its
 * rounding, and on the canvas above the card.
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
    cornerRadius: CARD.radius,
    fills: [solid(1, 0, 0)],
    effects,
    pluginData: withShaderPaints({ pluginData: [] }, [], [saved], effects)
  })
  const middle = CARD.x + CARD.size / 2
  return {
    top: { x: middle, y: CARD.y + 20 },
    bottom: { x: middle, y: CARD.y + CARD.size - 20 },
    shadow: { x: CARD.x + CARD.size + 5, y: middle },
    corner: { x: CARD.x + 3, y: CARD.y + 3 },
    canvas: { x: CARD.x + 3, y: CARD.y - 20 }
  }
}
