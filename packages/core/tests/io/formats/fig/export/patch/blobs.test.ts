import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import { layerNamed } from '#core-tests/helpers/fig/patch'

import { createEditor } from '@open-pencil/core'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { keepCitedBlobs } from '#core/io/formats/fig/export/patch/blobs'
import { sameValueOf } from '#core/io/formats/fig/export/patch/fields'

setDefaultTimeout(60_000)

const corner = { x: 0, y: 0 }

/** An open path through `points`, its tangents flat. */
function pathThrough(points: Vector[]): VectorNetwork {
  return {
    vertices: points,
    segments: points.slice(1).map((_, index) => ({
      start: index,
      end: index + 1,
      tangentStart: corner,
      tangentEnd: corner
    })),
    regions: []
  }
}

const L_SHAPE = [corner, { x: 20, y: 0 }, { x: 20, y: 20 }]
const MOVED = [corner, { x: 0, y: 20 }, { x: 20, y: 20 }]
const ZIGZAG = [corner, { x: 10, y: 20 }, { x: 20, y: 0 }]

function addVector(graph: SceneGraph, name: string, x: number, points = L_SHAPE) {
  return graph.createNode('VECTOR', graph.getPages()[0].id, {
    name,
    x,
    width: 20,
    height: 20,
    vectorNetwork: pathThrough(points)
  })
}

/** A saved document with vectors, whose records cite blobs for their paths and geometry. */
async function vectorDocument(...names: string[]): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  names.forEach((name, index) => addVector(graph, name, index * 40))
  return exportFigFile(graph)
}

const blobCount = (bytes: Uint8Array) => parseFigBuffer(bytes.slice().buffer).blobs.length

/** The vertices a layer of the reopened document has. */
async function verticesOf(bytes: Uint8Array, name: string) {
  const graph = await open(bytes)
  return layerNamed(graph, name).vectorNetwork?.vertices.map(({ x, y }) => ({ x, y }))
}

describe('blobs of an edited document written into its archive', () => {
  test('renaming a vector adds no blob for the path it did not change', async () => {
    const bytes = await vectorDocument('Path')
    expect(blobCount(bytes)).toBeGreaterThan(0)
    const graph = await open(bytes)
    graph.updateNode(layerNamed(graph, 'Path').id, { name: 'Renamed' })
    expect(blobCount(await exportFigFile(graph))).toBe(blobCount(bytes))
  })

  test('an edit saved after its undo writes the bytes the archive holds', async () => {
    const bytes = await vectorDocument('Path')
    const graph = await open(bytes)
    const editor = createEditor({ graph })
    try {
      editor.updateNodeWithUndo(layerNamed(graph, 'Path').id, { name: 'Renamed' }, 'Rename')
      expect(await exportFigFile(graph)).not.toEqual(bytes)
      editor.undo.undo()
      expect(await exportFigFile(graph)).toEqual(bytes)
    } finally {
      editor.dispose()
    }
  })

  test('a path edit that keeps the layer its size is saved', async () => {
    const graph = await open(await vectorDocument('Path'))
    graph.updateNode(layerNamed(graph, 'Path').id, { vectorNetwork: pathThrough(MOVED) })
    expect(await verticesOf(await exportFigFile(graph), 'Path')).toEqual(MOVED)
  })

  test('a vector added before a rename leaves the renamed path its blobs', async () => {
    const bytes = await vectorDocument('Path')
    const added = await open(bytes)
    addVector(added, 'Added', 40, ZIGZAG)
    const alone = blobCount(await exportFigFile(added))
    const graph = await open(bytes)
    addVector(graph, 'Added', 40, ZIGZAG)
    graph.updateNode(layerNamed(graph, 'Path').id, { name: 'Renamed' })
    const saved = await exportFigFile(graph)
    expect(blobCount(saved)).toBe(alone)
    expect(await verticesOf(saved, 'Renamed')).toEqual(L_SHAPE)
    expect(await verticesOf(saved, 'Added')).toEqual(ZIGZAG)
  })

  test('blobs kept after ones a narrowed record drops are cited by their new indices', async () => {
    const bytes = await vectorDocument('First', 'Second')
    const graph = await open(bytes)
    // The first is written first, and its geometry blobs are dropped with the fields it keeps.
    graph.updateNode(layerNamed(graph, 'First').id, { name: 'Renamed' })
    graph.updateNode(layerNamed(graph, 'Second').id, { vectorNetwork: pathThrough(MOVED) })
    const saved = await exportFigFile(graph)
    expect(blobCount(saved)).toBeGreaterThan(blobCount(bytes))
    expect(await verticesOf(saved, 'Renamed')).toEqual(L_SHAPE)
    expect(await verticesOf(saved, 'Second')).toEqual(MOVED)
  })
})

const SQUARE = [corner, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]
const DIAMOND = [
  { x: 10, y: 0 },
  { x: 20, y: 10 },
  { x: 10, y: 20 },
  { x: 0, y: 10 }
]

/** The bytes of a closed outline through `points`; the encoder flips y, as glyphs are y-up. */
function outlineBlob(points: Vector[]): Uint8Array {
  return encodePathCommandsBlob([
    ...points.map(({ x, y }, index) => ({
      type: index === 0 ? ('M' as const) : ('L' as const),
      x,
      y: -y
    })),
    { type: 'Z' as const }
  ])
}

const outline = (points: Vector[]) => [
  { windingRule: 'NONZERO' as const, commandsBlob: outlineBlob(points) }
]

/** A component holding an outlined vector, and an instance "Copy" whose derived data cites it. */
async function instanceDocument(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Icon', width: 20, height: 20 })
  graph.createNode('VECTOR', component.id, {
    name: 'Path',
    width: 20,
    height: 20,
    vectorNetwork: pathThrough(L_SHAPE),
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    fillGeometry: outline(SQUARE)
  })
  graph.createInstance(component.id, page, { name: 'Copy', x: 40 })
  return exportFigFile(graph)
}

const instanceLayer = (graph: SceneGraph) => graph.getChildren(layerNamed(graph, 'Copy').id)[0]

describe('blobs an instance cites for the geometry of its layers', () => {
  test('renaming an instance adds no blob for the outlines it did not change', async () => {
    const bytes = await instanceDocument()
    const graph = await open(bytes)
    graph.updateNode(layerNamed(graph, 'Copy').id, { name: 'Renamed' })
    expect(blobCount(await exportFigFile(graph))).toBe(blobCount(bytes))
  })

  test('an outline edit inside an instance is saved after a vector added first', async () => {
    const graph = await open(await instanceDocument())
    addVector(graph, 'Added', 80, ZIGZAG)
    graph.updateNode(instanceLayer(graph).id, { fillGeometry: outline(DIAMOND) })
    const reopened = await open(await exportFigFile(graph))
    expect(instanceLayer(reopened).fillGeometry[0]?.commandsBlob).toEqual(outlineBlob(DIAMOND))
    expect(await verticesOf(await exportFigFile(reopened), 'Added')).toEqual(ZIGZAG)
  })
})

describe('sameValueOf', () => {
  const geometry = (commandsBlob: number) => [{ windingRule: 'NONZERO', commandsBlob }]
  // Both writes hold the archive's one blob at index 0, then the blobs each made.
  const archived = new Uint8Array([1, 2])
  const saved = [archived, new Uint8Array([1, 2]), new Uint8Array([3])]
  const current = [archived, new Uint8Array([3]), new Uint8Array([1, 2])]
  const same = sameValueOf(saved, current, 1)

  test('compares indices past the archive blobs by the bytes they name', () => {
    expect(same(geometry(1), geometry(2), 'fillGeometry')).toBe(true)
    expect(same(geometry(1), geometry(1), 'fillGeometry')).toBe(false)
    expect(same({ fillGeometry: geometry(2) }, { fillGeometry: geometry(1) })).toBe(true)
  })

  test('compares an archive index with a new one by index, whatever the bytes', () => {
    expect(same(geometry(0), geometry(2), 'fillGeometry')).toBe(false)
    expect(same(geometry(1), geometry(0), 'fillGeometry')).toBe(false)
    expect(same(geometry(0), geometry(0), 'fillGeometry')).toBe(true)
  })
})

describe('keepCitedBlobs', () => {
  const guid = { sessionID: 1, localID: 2 }

  test('keeps a record citing no new blob as it is', () => {
    const record = { guid, vectorData: { vectorNetworkBlob: 0 } } as NodeChange
    const kept = keepCitedBlobs({ records: [record], fields: [] }, [new Uint8Array([1])], 1)
    expect(kept?.records[0]).toBe(record)
    expect(kept?.blobs).toEqual([])
  })

  test('declines a record citing an index past the blobs it has', () => {
    const record = { guid, vectorData: { vectorNetworkBlob: 3 } } as NodeChange
    expect(keepCitedBlobs({ records: [record], fields: [] }, [new Uint8Array([1])], 1)).toBeNull()
  })
})
