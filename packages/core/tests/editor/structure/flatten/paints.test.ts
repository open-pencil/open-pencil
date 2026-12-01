import { afterEach, describe, expect, test } from 'bun:test'

import { distinctPixels, encode } from '#core-tests/helpers/adjusted-images'
import { createEditorWithRenderer, disposeFlattenEditors } from '#core-tests/helpers/flatten'

import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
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

type Placed = Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'>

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

  test('a Fill image becomes a crop over the source layer only', async () => {
    const { before, vector, fill } = await flattenBesideEmpty({
      x: SIDE,
      width: SIDE,
      height: SIDE,
      fills: [IMAGE]
    })
    expect(fill.imageScaleMode).toBe('CROP')
    expectSamePoints(imageOnPage(fill, vector), imageOnPage(before.fills[0], before))
  })

  test('a rotated layer keeps its gradient and image where they drew', async () => {
    const source = { x: 50, y: 10, width: 30, height: 20, rotation: 30 }
    const gradient = await flattenBesideEmpty({ ...source, fills: [LINEAR] })
    expectSamePoints(
      gradientOnPage(gradient.fill, gradient.vector),
      gradientOnPage(gradient.before.fills[0], gradient.before)
    )
    const image = await flattenBesideEmpty({ ...source, fills: [IMAGE] })
    expectSamePoints(
      imageOnPage(image.fill, image.vector),
      imageOnPage(image.before.fills[0], image.before)
    )
  })

  test('a tile keeps its paint as it was', async () => {
    const tile: Fill = { ...IMAGE, imageScaleMode: 'TILE', scale: 0.5 }
    const { fill } = await flattenBesideEmpty({ x: SIDE, width: SIDE, height: SIDE, fills: [tile] })
    expect(fill).toEqual(tile)
  })

  test('a Fit image with clear bands stays Fit, as a crop would smear its edges into them', async () => {
    const fit: Fill = { ...IMAGE, imageScaleMode: 'FIT' }
    const { fill } = await flattenBesideEmpty({ x: SIDE, width: SIDE, height: SIDE, fills: [fit] })
    expect(fill).toEqual(fit)
  })

  test('a Fit image that fills its layer becomes a crop over that layer only', async () => {
    const fit: Fill = { ...IMAGE, imageScaleMode: 'FIT' }
    const { before, vector, fill } = await flattenBesideEmpty({
      x: SIDE,
      width: SIDE,
      height: SIDE / 2,
      fills: [fit]
    })
    expect(fill.imageScaleMode).toBe('CROP')
    expectSamePoints(imageOnPage(fill, vector), imageOnPage(before.fills[0], before))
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
      const fills = [LINEAR, IMAGE]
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
