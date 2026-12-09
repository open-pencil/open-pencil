import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt, motionTimeline } from '@open-pencil/scene-graph/motion'
import { OPEN_PENCIL_PLUGIN_DATA, pluginDataEntry } from '@open-pencil/scene-graph/plugin-data'
import {
  createSprite,
  layerFieldsAt,
  readSprite,
  spriteDuration,
  spriteFrameAt,
  spriteFrameStart,
  spriteLayersAt,
  type PixelLayer
} from '@open-pencil/scene-graph/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const FRAMES = { frames: [100, 300, 100] }

/**
 * A sprite in a frame of a design, with three frames of 100, 300, and 100 ms: its layer draws A
 * in the first, B moved right in the second, and a link to the first in the third.
 */
function setup() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const holder = graph.createNode('FRAME', page.id, { name: 'Holder', width: 100, height: 100 })
  const sprite = createSprite(graph, holder.id, { width: 4, height: 4 })
  const data = { ...expectDefined(readSprite(sprite), 'sprite'), frames: FRAMES.frames }
  graph.updateNode(sprite.id, {
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.sprite, data)]
  })
  const layer: PixelLayer = {
    kind: 'IMAGE',
    cels: [
      { frame: 0, x: 0, y: 0, width: 2, height: 2, opacity: 1, image: A },
      { frame: 1, x: 2, y: 1, width: 2, height: 2, opacity: 1, image: B },
      { frame: 2, x: 0, y: 0, width: 0, height: 0, opacity: 1, link: 0 }
    ]
  }
  const node = expectDefined(graph.getChildren(sprite.id)[0], 'layer')
  graph.updateNode(node.id, {
    ...layerFieldsAt(expectDefined(graph.getNode(sprite.id), 'sprite'), data, layer, 0),
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.pixelLayer, layer)]
  })
  return { graph, holder, sprite: expectDefined(graph.getNode(sprite.id), 'sprite'), node }
}

describe('sprite timing', () => {
  test('plays each frame for its own duration, over and over', () => {
    expect(spriteDuration(FRAMES)).toBe(0.5)
    expect([0, 0.099, 0.1, 0.399, 0.4, 0.5, 0.65].map((t) => spriteFrameAt(FRAMES, t))).toEqual([
      0, 0, 1, 1, 2, 0, 1
    ])
    expect(spriteFrameStart(FRAMES, 2)).toBe(0.4)
  })

  test('is a timeline that loops for as long as its frames take', () => {
    const { sprite } = setup()
    expect(motionTimeline(sprite)).toMatchObject({ duration: 0.5, loop: true, autoplay: true })
  })

  test('draws each layer’s cel of the frame a moment falls in, and nothing in the frame it shows', () => {
    const { graph, sprite, node } = setup()
    expect(spriteLayersAt(graph, sprite, 0.05).size).toBe(0)
    expect(spriteLayersAt(graph, sprite, 0.2).get(node.id)).toMatchObject({ x: 2, y: 1 })
    expect(spriteLayersAt(graph, sprite, 0.2).get(node.id)?.fills?.[0]?.imageHash).toBe(B)
  })

  test('a frame linked to the shown one draws the shown one’s edits', () => {
    const { graph, sprite, node } = setup()
    graph.updateNode(node.id, { x: 1 })
    expect(spriteLayersAt(graph, sprite, 0.45).get(node.id)).toMatchObject({ x: 1, y: 0 })
  })

  test('plays inside the frame that holds it, on that frame’s clock', () => {
    const { graph, holder, node } = setup()
    expect(animatedLayersAt(graph, holder.id, 0.2).get(node.id)?.fields).toMatchObject({ x: 2 })
  })
})
