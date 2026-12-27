import { afterEach, describe, expect, test } from 'bun:test'

import { distinctPixels, encode } from '#core-tests/helpers/adjusted-images'
import { createEditorWithRenderer, disposeFlattenEditors } from '#core-tests/helpers/flatten'
import { mapValues } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'
import type {
  Fill,
  SceneGraph,
  SceneNode,
  VectorNetwork,
  VectorRegion
} from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { invertGradientTransform } from '@open-pencil/scene-graph/gradient'
import { computeImageHash, imageFillMatrix } from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeFlattenEditors)

const SIDE = 40
const IMAGE_WIDTH = 20
const IMAGE_HEIGHT = 10
const PNG = encode(distinctPixels(IMAGE_WIDTH * IMAGE_HEIGHT), IMAGE_WIDTH, IMAGE_HEIGHT)
const HASH = computeImageHash(PNG)

const LINEAR: Fill = {
  type: 'GRADIENT_LINEAR',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  gradientStops: [
    { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0 },
    { color: { r: 0, g: 0, b: 1, a: 1 }, position: 1 }
  ],
  gradientTransform: { m00: 0.5, m01: 0.25, m02: 0.1, m10: -0.2, m11: 1, m12: 0 }
}

const IMAGE: Fill = {
  type: 'IMAGE',
  color: { r: 0, g: 0, b: 0, a: 0 },
  opacity: 1,
  visible: true,
  imageHash: HASH,
  imageScaleMode: 'FILL'
}

const CROP: Fill = {
  ...IMAGE,
  imageScaleMode: 'CROP',
  imageTransform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.75, m12: 0.1 }
}

// Figma's Flatten, live-verified: a 40 × 40 shape at x 40 beside an empty one at x 0 gets this
// transform on its paints in the 80 × 40 vector, whatever their scale mode.
const SHAPE_IN_RIGHT_HALF = { m00: 2, m01: 0, m02: -1, m10: 0, m11: 1, m12: 0 }

function rounded(matrix: Fill['imageTransform']) {
  return matrix && mapValues(matrix, (value) => Math.round(value * 1e6) / 1e6 + 0)
}

const GRADIENT_POINTS: Vector[] = [
  { x: 0, y: 0.5 },
  { x: 1, y: 0.5 },
  { x: 0.5, y: 0 }
]

const IMAGE_CORNERS: Vector[] = [
  { x: 0, y: 0 },
  { x: IMAGE_WIDTH, y: 0 },
  { x: 0, y: IMAGE_HEIGHT }
]

type Placed = Pick<
  SceneNode,
  'x' | 'y' | 'width' | 'height' | 'rotation' | 'skew' | 'flipX' | 'flipY'
>

function gradientOnPage(fill: Fill, layer: Placed): Vector[] {
  const toUnit = Matrix.fromAffine(
    invertGradientTransform(expectDefined(fill.gradientTransform, 'gradient transform'))
  )
  const toPage = Matrix.multiply(
    getNodeLocalMatrix({ ...layer, type: 'RECTANGLE' }),
    Matrix.scaled(layer.width, layer.height),
    toUnit
  )
  return GRADIENT_POINTS.map((point) => Matrix.mapPoint(toPage, point))
}

function imageOnPage(fill: Fill, layer: Placed): Vector[] {
  const toPage: Mat3 = Matrix.multiply(
    getNodeLocalMatrix({ ...layer, type: 'RECTANGLE' }),
    imageFillMatrix(fill, layer, IMAGE_WIDTH, IMAGE_HEIGHT)
  )
  return IMAGE_CORNERS.map((point) => Matrix.mapPoint(toPage, point))
}

function expectSamePoints(actual: Vector[], expected: Vector[]) {
  expect(actual).toHaveLength(expected.length)
  for (const [index, point] of actual.entries()) {
    expect(point.x).toBeCloseTo(expected[index].x, 6)
    expect(point.y).toBeCloseTo(expected[index].y, 6)
  }
}

async function flattenBesideEmpty(
  source: Partial<SceneNode>,
  emptyBox: Partial<SceneNode> = { width: SIDE, height: SIDE }
) {
  const { editor } = await createEditorWithRenderer()
  const graph: SceneGraph = editor.graph
  graph.images.set(HASH, PNG)
  const pageId = editor.state.currentPageId
  const empty = graph.createNode('RECTANGLE', pageId, { ...emptyBox, fills: [] })
  const painted = graph.createNode('RECTANGLE', pageId, source)
  const before = { ...painted, fills: painted.fills.map((fill) => ({ ...fill })) }
  editor.select([empty.id, painted.id])
  editor.flattenSelected()
  const vector = expectDefined(graph.getNode([...editor.state.selectedIds][0]), 'vector')
  const regionFills = (vector.vectorNetwork?.regions ?? []).flatMap((region) => region.fills ?? [])
  return { before, vector, fill: expectDefined(regionFills[0], 'region fill') }
}

describe('flatten keeps paint placement', () => {
  test('a gradient draws over the source layer only, not the whole vector', async () => {
    const { before, vector, fill } = await flattenBesideEmpty({
      x: SIDE,
      width: SIDE,
      height: SIDE,
      fills: [LINEAR]
    })
    expect([vector.width, vector.height]).toEqual([2 * SIDE, SIDE])
    expectSamePoints(gradientOnPage(fill, vector), gradientOnPage(before.fills[0], before))
  })

  test('a gradient far from the origin still fits a source a little smaller than the vector', async () => {
    const far = 2 ** 20
    const { before, vector, fill } = await flattenBesideEmpty(
      { x: far, width: 1, height: 1, fills: [LINEAR] },
      { x: far, width: 1.5, height: 1 }
    )
    expect([vector.width, vector.height]).toEqual([1.5, 1])
    expectSamePoints(gradientOnPage(fill, vector), gradientOnPage(before.fills[0], before))
  })

  // In Figma's own export a 2:1 Fill or Fit image on the shape at x 40 then covers the whole
  // 80 × 40 vector: only the transform moves, the image is laid out over the vector.
  for (const imageScaleMode of ['FILL', 'FIT'] as const) {
    test(`a ${imageScaleMode} image is drawn over the whole vector, as in Figma`, async () => {
      const paint: Fill = { ...IMAGE, imageScaleMode }
      const { vector, fill } = await flattenBesideEmpty({
        x: SIDE,
        width: SIDE,
        height: SIDE,
        fills: [paint]
      })
      expectSamePoints(imageOnPage(fill, vector), [
        { x: vector.x, y: vector.y },
        { x: vector.x + 2 * SIDE, y: vector.y },
        { x: vector.x, y: vector.y + SIDE }
      ])
    })
  }

  for (const imageScaleMode of ['FILL', 'FIT', 'TILE'] as const) {
    test(`a ${imageScaleMode} image keeps its mode and takes Figma's transform`, async () => {
      const paint: Fill = { ...IMAGE, imageScaleMode, scale: 0.5 }
      const { fill } = await flattenBesideEmpty({
        x: SIDE,
        width: SIDE,
        height: SIDE,
        fills: [paint]
      })
      expect({ ...fill, imageTransform: undefined }).toEqual({
        ...paint,
        imageTransform: undefined
      })
      expect(rounded(fill.imageTransform)).toEqual(SHAPE_IN_RIGHT_HALF)
    })
  }

  test('a crop draws over the source layer only, not the whole vector', async () => {
    const { before, vector, fill } = await flattenBesideEmpty({
      x: SIDE,
      width: SIDE,
      height: SIDE,
      fills: [CROP]
    })
    expect(fill.imageScaleMode).toBe('CROP')
    expectSamePoints(imageOnPage(fill, vector), imageOnPage(before.fills[0], before))
  })

  test('a rotated layer keeps its gradient and crop where they drew', async () => {
    const source = { x: 50, y: 10, width: 30, height: 20, rotation: 30, skew: 0 }
    const gradient = await flattenBesideEmpty({ ...source, fills: [LINEAR] })
    expectSamePoints(
      gradientOnPage(gradient.fill, gradient.vector),
      gradientOnPage(gradient.before.fills[0], gradient.before)
    )
    const image = await flattenBesideEmpty({ ...source, fills: [CROP] })
    expectSamePoints(
      imageOnPage(image.fill, image.vector),
      imageOnPage(image.before.fills[0], image.before)
    )
  })

  const WHOLE_VECTOR_BOXES = [
    { x: 5, y: 5, width: SIDE, height: SIDE },
    { x: 0.1, y: 0.3, width: 33.3, height: 17.7 },
    { x: 1000.123, y: 2000.7, width: 333.3, height: 0.7 },
    { x: -77.77, y: 12.345, width: 0.33, height: 91.9 },
    { x: 1048576.3, y: -524287.9, width: 0.7, height: 3.3 },
    { x: 123456.789, y: 98765.4321, width: 1234.5, height: 0.25 }
  ]

  for (const box of WHOLE_VECTOR_BOXES) {
    test(`a layer that is the whole vector keeps its paints unchanged at ${box.x}, ${box.y}`, async () => {
      const { editor } = await createEditorWithRenderer()
      editor.graph.images.set(HASH, PNG)
      const fills = [LINEAR, IMAGE, CROP]
      const rect = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
        ...box,
        fills
      })
      editor.select([rect.id])
      editor.flattenSelected()
      const vector = editor.graph.getNode([...editor.state.selectedIds][0])
      expect(vector?.fills).toEqual(fills)
    })
  }
})

function solid(r: number, g: number, b: number): Fill {
  return { type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }
}

const RED = solid(1, 0, 0)
const BLUE = solid(0, 0, 1)

function regionLeft(network: VectorNetwork, region: VectorRegion): number {
  return region.loops.flat().reduce((left, index) => {
    const { start, end } = network.segments[index]
    return Math.min(left, network.vertices[start].x, network.vertices[end].x)
  }, Infinity)
}

function regionsLeftToRight(vector: SceneNode): VectorRegion[] {
  const network = expectDefined(vector.vectorNetwork, 'vector network')
  return network.regions.toSorted((a, b) => regionLeft(network, a) - regionLeft(network, b))
}

function flattenSelection(editor: Editor, ids: string[]): SceneNode {
  editor.select(ids)
  editor.flattenSelected()
  return expectDefined(editor.graph.getNode([...editor.state.selectedIds][0]), 'vector')
}

async function sideBySide(left: Fill[], right: Fill[]) {
  const { editor } = await createEditorWithRenderer()
  const pageId = editor.state.currentPageId
  const rects = [left, right].map((fills, index) =>
    editor.graph.createNode('RECTANGLE', pageId, {
      x: index * SIDE,
      width: SIDE,
      height: SIDE,
      fills
    })
  )
  const before = rects.map((rect) => ({ ...rect, fills: rect.fills.map((fill) => ({ ...fill })) }))
  const once = flattenSelection(
    editor,
    rects.map((rect) => rect.id)
  )
  const onceSnapshot = structuredClone({ fills: once.fills, network: once.vectorNetwork })
  const twice = flattenSelection(editor, [once.id])
  return { before, onceSnapshot, twice }
}

describe('flattening a vector again', () => {
  test('keeps each region in its own fills', async () => {
    const { twice } = await sideBySide([RED], [BLUE])
    expect(regionsLeftToRight(twice).map((region) => region.fills)).toEqual([[RED], [BLUE]])
  })

  test('keeps each region of one gradient where it drew on the page', async () => {
    const { before, twice } = await sideBySide([LINEAR], [LINEAR])
    const regions = regionsLeftToRight(twice)
    expect(regions).toHaveLength(2)
    for (const [index, region] of regions.entries()) {
      const fill = expectDefined(region.fills?.[0], 'region fill')
      expectSamePoints(
        gradientOnPage(fill, twice),
        gradientOnPage(before[index].fills[0], before[index])
      )
    }
  })

  test('takes a vector without region fills whole, in its layer fills', async () => {
    const { onceSnapshot, twice } = await sideBySide([RED], [RED])
    expect(onceSnapshot.network?.regions).toHaveLength(2)
    expect(onceSnapshot.network?.regions.some((region) => region.fills)).toBe(false)
    const network = expectDefined(twice.vectorNetwork, 'vector network')
    expect(twice.fills).toEqual([RED])
    expect(network.regions).toHaveLength(1)
    expect(network.regions[0].fills).toBeUndefined()
    expect([twice.width, twice.height]).toEqual([2 * SIDE, SIDE])
  })
})
