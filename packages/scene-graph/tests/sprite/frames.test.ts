import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { layerResizes, layerRotates } from '@open-pencil/scene-graph/generated'
import { OPEN_PENCIL_PLUGIN_DATA, pluginDataEntry } from '@open-pencil/scene-graph/plugin-data'
import {
  celAt,
  createSprite,
  layerFieldsAt,
  pixelLayerSchema,
  readPixelLayer,
  readSprite,
  shownPixelLayer,
  spriteFrameChanges,
  spriteLayers,
  type PixelLayer
} from '@open-pencil/scene-graph/sprite'
import { layerDependencies } from '@open-pencil/scene-graph/transfer'
import { expectDefined } from '@open-pencil/test-support/assert'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const INDICES = 'c'.repeat(40)

/** A two-frame layer: its own cel in frame 0 and a link to it in frame 1. */
const LINKED: PixelLayer = {
  kind: 'IMAGE',
  cels: [
    { frame: 0, x: 1, y: 2, width: 2, height: 2, opacity: 1, image: A, indices: INDICES },
    { frame: 1, x: 0, y: 0, width: 0, height: 0, opacity: 1, link: 0 }
  ]
}

function spriteWith(layer: PixelLayer): { graph: SceneGraph; sprite: SceneNode; node: SceneNode } {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const sprite = createSprite(graph, page.id, { width: 4, height: 4 })
  graph.updateNode(sprite.id, {
    pluginData: [
      pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.sprite, {
        ...expectDefined(readSprite(sprite), 'sprite'),
        frames: [100, 100]
      })
    ]
  })
  const node = expectDefined(graph.getChildren(sprite.id)[0], 'layer')
  // Placed as a reader places a layer: drawing frame 0, with every frame in its plugin data.
  const data = expectDefined(readSprite(expectDefined(graph.getNode(sprite.id), 'sprite')), 'data')
  graph.updateNode(node.id, {
    ...layerFieldsAt(sprite, data, layer, 0),
    pluginData: [pluginDataEntry(OPEN_PENCIL_PLUGIN_DATA.pixelLayer, layer)]
  })
  return { graph, sprite, node }
}

describe('sprite frames', () => {
  test('a linked cel draws the cel it shares, and a link to nothing draws nothing', () => {
    expect(celAt(LINKED, 1)?.image).toBe(A)
    expect(
      celAt({ kind: 'IMAGE', cels: [{ ...LINKED.cels[1], frame: 0, link: 3 }] }, 0)
    ).toBeUndefined()
  })

  test('showing a frame keeps what the shown one draws, then draws the next', () => {
    const { graph, sprite, node } = spriteWith(LINKED)
    expect(node.fills[0]?.imageHash).toBe(A)
    graph.updateNode(node.id, { x: 3 })
    for (const { id, changes } of spriteFrameChanges(graph, sprite.id, 1))
      graph.updateNode(id, changes)
    // The link shares the moved cel, so frame 1 draws it moved too.
    expect(expectDefined(graph.getNode(node.id), 'layer')).toMatchObject({ x: 3, y: 2 })
    expect(readSprite(expectDefined(graph.getNode(sprite.id), 'sprite'))?.frame).toBe(1)
    expect(readPixelLayer(expectDefined(graph.getNode(node.id), 'layer'))?.cels[0]?.x).toBe(3)
  })

  test('a new image replaces the shared cel and drops indices that no longer match', () => {
    const { graph, sprite, node } = spriteWith(LINKED)
    for (const { id, changes } of spriteFrameChanges(graph, sprite.id, 1))
      graph.updateNode(id, changes)
    const shown = expectDefined(graph.getNode(node.id), 'layer')
    graph.updateNode(node.id, {
      fills: [{ ...expectDefined(shown.fills[0], 'fill'), imageHash: B }]
    })
    const spriteNode = expectDefined(graph.getNode(sprite.id), 'sprite')
    const stored = shownPixelLayer(
      spriteNode,
      expectDefined(readSprite(spriteNode), 'sprite'),
      expectDefined(graph.getNode(node.id), 'layer'),
      LINKED
    )
    expect(stored.cels).toEqual([
      { frame: 0, x: 1, y: 2, width: 2, height: 2, opacity: 1, image: B },
      LINKED.cels[1]
    ])
  })

  test('lists layers bottom first with their depth, skipping what is not a sprite layer', () => {
    const { graph, sprite } = spriteWith(LINKED)
    graph.createNode('RECTANGLE', sprite.id, { name: 'Drawn over' })
    expect(spriteLayers(graph, sprite.id).map(({ node, depth }) => [node.name, depth])).toEqual([
      ['Layer 1', 0]
    ])
  })

  test('a copy of a layer brings every frame’s images and indices', () => {
    const { graph, node } = spriteWith(LINKED)
    expect([...layerDependencies(graph, [node]).images].sort()).toEqual([A, INDICES])
  })

  test('a cel has its own image or a link, never both', () => {
    const both = { kind: 'IMAGE', cels: [{ ...LINKED.cels[0], link: 1 }] }
    expect(v.safeParse(pixelLayerSchema, both).success).toBe(false)
  })
})

describe('a sprite’s size', () => {
  test('is its pixels: neither the sprite nor its layers resize or turn by handles', () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const sprite = createSprite(graph, page.id)
    const layer = expectDefined(graph.getChildren(sprite.id)[0], 'layer')
    const frame = graph.createNode('FRAME', page.id)
    expect([sprite, layer].map((node) => [layerResizes(node), layerRotates(node)])).toEqual([
      [false, false],
      [false, false]
    ])
    expect([layerResizes(frame), layerRotates(frame)]).toEqual([true, true])
  })
})
