import { describe, expect, test } from 'bun:test'

import { encode } from 'fast-png'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { createSprite, spriteFrameChanges } from '@open-pencil/scene-graph/sprite'
import {
  ASE_LAYER_FLAGS,
  aseFromSpriteGraph,
  readAseFile,
  spriteGraphFromAse,
  SpriteFileError,
  writeAseFile,
  type AseFile
} from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

const RED = { r: 255, g: 0, b: 0, a: 255 }
const BLUE = { r: 0, g: 0, b: 255, a: 255 }

function firstLayer(graph: SceneGraph): SceneNode {
  const page = expectDefined(graph.getPages()[0], 'page')
  const sprite = expectDefined(graph.getChildren(page.id)[0], 'sprite')
  return expectDefined(graph.getChildren(sprite.id)[0], 'layer')
}

/** Two frames of one layer: red at the corner, then a linked copy, then blue elsewhere. */
function animation(): AseFile {
  return aseFile({
    width: 4,
    height: 4,
    layers: [aseLayer('Ball')],
    frames: [
      aseFrame([aseImageCel(0, 1, 1, rgbaPixels(1, RED))], 120),
      aseFrame(
        [{ ...aseImageCel(0, 0, 0, new Uint8Array()), content: { type: 'linked', frame: 0 } }],
        80
      ),
      aseFrame([aseImageCel(0, 2, 1, rgbaPixels(2, BLUE), { x: 2, y: 3 })], 60)
    ]
  })
}

/** Shows `frame` as the editor's action does. */
function show(graph: SceneGraph, frame: number) {
  const sprite = expectDefined(graph.getNode(firstLayer(graph).parentId ?? ''), 'sprite')
  for (const { id, changes } of spriteFrameChanges(graph, sprite.id, frame))
    graph.updateNode(id, changes)
}

describe('aseFromSpriteGraph', () => {
  test('writes back the file it was read from, whichever frame is shown', () => {
    const file = animation()
    const graph = spriteGraphFromAse(file)
    expect(readAseFile(writeAseFile(aseFromSpriteGraph(graph)))).toEqual(file)
    show(graph, 2)
    expect(firstLayer(graph)).toMatchObject({ x: 2, y: 3, width: 2, height: 1 })
    show(graph, 1)
    expect(readAseFile(writeAseFile(aseFromSpriteGraph(graph)))).toEqual(file)
  })

  test('moves the shown cel with its layer, and a linked cel moves the cel it shares', () => {
    const graph = spriteGraphFromAse(animation())
    show(graph, 1)
    graph.updateNode(firstLayer(graph).id, { x: 3, y: 2 })
    const written = aseFromSpriteGraph(graph)
    expect(written.frames[0]?.cels[0]).toMatchObject({ x: 3, y: 2 })
    expect(written.frames[1]?.cels[0]?.content).toEqual({ type: 'linked', frame: 0 })
  })

  test('writes a sprite drawn larger at its own size', () => {
    const graph = spriteGraphFromAse(animation())
    const sprite = expectDefined(graph.getNode(firstLayer(graph).parentId ?? ''), 'sprite')
    graph.updateNode(sprite.id, { width: 16, height: 16 })
    show(graph, 2)
    expect(firstLayer(graph)).toMatchObject({ x: 8, y: 12, width: 8, height: 4 })
    expect(aseFromSpriteGraph(graph).frames[2]?.cels[0]).toMatchObject({ x: 2, y: 3 })
  })

  test('writes an indexed sprite by its indices, and a new image by the nearest palette colors', () => {
    const file = aseFile({
      colorDepth: 8,
      transparentIndex: 0,
      palette: [
        { color: { r: 0, g: 0, b: 0, a: 255 }, name: null },
        { color: RED, name: null },
        { color: BLUE, name: null }
      ],
      layers: [aseLayer('Ink')],
      // Index 0 is transparent here, so only its indices keep it apart from black.
      frames: [aseFrame([aseImageCel(0, 2, 1, new Uint8Array([0, 1]))])]
    })
    const graph = spriteGraphFromAse(file)
    expect(readAseFile(writeAseFile(aseFromSpriteGraph(graph)))).toEqual(file)

    const drawn = encode({
      width: 3,
      height: 1,
      data: new Uint8Array([250, 10, 0, 255, 0, 0, 0, 0, 0, 0, 255, 255]),
      channels: 4,
      depth: 8
    })
    const hash = computeImageHash(drawn)
    graph.images.set(hash, drawn)
    const layer = firstLayer(graph)
    graph.updateNode(layer.id, {
      width: 3,
      fills: [{ ...expectDefined(layer.fills[0], 'fill'), imageHash: hash }]
    })
    expect(aseFromSpriteGraph(graph).frames[0]?.cels[0]?.content).toEqual({
      type: 'image',
      image: { width: 3, height: 1, pixels: new Uint8Array([1, 0, 2]) }
    })
  })

  test('writes what the layers panel changes', () => {
    const graph = spriteGraphFromAse(animation())
    graph.updateNode(firstLayer(graph).id, {
      name: 'Ball 2',
      visible: false,
      locked: true,
      opacity: 0.5
    })
    expect(aseFromSpriteGraph(graph).layers[0]).toMatchObject({
      name: 'Ball 2',
      flags: 0,
      opacity: 128
    })
    graph.updateNode(firstLayer(graph).id, { visible: true, locked: false })
    expect(aseFromSpriteGraph(graph).layers[0]?.flags).toBe(
      ASE_LAYER_FLAGS.visible | ASE_LAYER_FLAGS.editable
    )
  })

  test('writes an empty frame when its cel is taken away', () => {
    const graph = spriteGraphFromAse(animation())
    graph.updateNode(firstLayer(graph).id, { fills: [] })
    expect(aseFromSpriteGraph(graph).frames[0]?.cels).toEqual([])
  })

  test('saves a new sprite, and refuses a document without exactly one', () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    expect(() => aseFromSpriteGraph(graph)).toThrow(SpriteFileError)
    createSprite(graph, page.id)
    const file = readAseFile(writeAseFile(aseFromSpriteGraph(graph)))
    expect({
      width: file.width,
      layers: file.layers.map((layer) => layer.name),
      frames: file.frames.length
    }).toEqual({
      width: 32,
      layers: ['Layer 1'],
      frames: 1
    })
    createSprite(graph, page.id)
    expect(() => aseFromSpriteGraph(graph)).toThrow(/holds one sprite; the document has 2/)
  })
})
