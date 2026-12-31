import { describe, expect, test } from 'bun:test'

import { documentRecords, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import { boxOutline } from '#fig-tests/helpers/box-outline'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { boundTo, expectSameShown } from '#fig-tests/helpers/scene-graph-crate/shown'
import { encodeVectorNetworkBlob } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'
import { guid } from '@open-pencil/test-support/fig/guid'

const OTHER_WIDTH = 40
const FRAME_WIDTH = 41
const SAME_WIDTH = 42

const PATH = encodeVectorNetworkBlob({
  vertices: [
    { x: 0, y: 50 },
    { x: 100, y: 50 }
  ],
  segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: []
})

const INSIDE = { x: 10, y: 10, width: 60, height: 20 }
const PAST_TOP_LEFT = { x: -12.3, y: -4.7, width: 60, height: 20 }
const PAST_BOTTOM_RIGHT = { x: 60, y: 30, width: 55.5, height: 33.3 }

const [NETWORK, GLYPH, FILL, STROKE] = [0, 1, 2, 3]

interface Lettering {
  stroke?: Rect
  /** Where its glyph's baseline starts. */
  glyph?: Vector
  fields?: Partial<NodeChange>
}

/** A text on a path 100 by 50 at 20, 30, in a frame whose width a variable gives. */
async function shownInBoth(
  { stroke, glyph, fields }: Lettering,
  frameWidth = 200
): Promise<SceneNode> {
  const records: NodeChange[] = [
    ...documentRecords({
      [OTHER_WIDTH]: [150, 150],
      [SAME_WIDTH]: [100, 100],
      [FRAME_WIDTH]: [frameWidth, frameWidth]
    }),
    {
      guid: guid(50),
      type: 'FRAME',
      name: 'Frame',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 200, y: 100 },
      variableConsumptionMap: boundTo({ WIDTH: FRAME_WIDTH })
    },
    {
      guid: guid(51),
      type: 'TEXT_PATH',
      name: 'Lettering',
      parentIndex: { guid: guid(50), position: 'a' },
      size: { x: 100, y: 50 },
      transform: { m00: 1, m01: 0, m02: 20, m10: 0, m11: 1, m12: 30 },
      horizontalConstraint: 'SCALE',
      fontSize: 10,
      textData: { characters: 'A' },
      vectorData: { vectorNetworkBlob: NETWORK, normalizedSize: { x: 100, y: 50 } },
      strokeWeight: 2,
      strokePaints: [
        { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
      ],
      ...(stroke && {
        fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: FILL }],
        strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: STROKE }]
      }),
      ...(glyph && {
        derivedTextData: {
          layoutSize: { x: 100, y: 50 },
          glyphs: [
            {
              commandsBlob: GLYPH,
              position: glyph,
              fontSize: 10,
              firstCharacter: 0,
              advance: 1,
              rotation: 0.5
            }
          ]
        }
      }),
      ...fields
    }
  ]
  const blobs = [PATH, boxOutline(INSIDE), boxOutline(INSIDE), boxOutline(stroke ?? INSIDE)]
  const { named } = await expectSameShown(new Uint8Array(await figArchiveOf(records, blobs)))
  return named('Lettering')
}

const savedPathBox = (box: Rect): Partial<NodeChange> => ({
  pluginData: [{ pluginID: 'open-pencil', key: 'textPathBox', value: JSON.stringify(box) }]
})

const boxOf = ({ x, y, width, height }: SceneNode) => ({ x, y, width, height })

describe('the box both readers give a text on a path', () => {
  test('is the one Figma saved where the lettering fits it', async () => {
    const text = await shownInBoth({ stroke: INSIDE, glyph: { x: 20, y: 30 } })
    expect(boxOf(text)).toEqual({ x: 20, y: 30, width: 100, height: 50 })
    expect(text.textPathBox).toEqual({ x: 0, y: 0, width: 100, height: 50 })
  })

  test('is the one Figma saved where there is no lettering yet', async () => {
    const text = await shownInBoth({})
    expect(boxOf(text)).toEqual({ x: 20, y: 30, width: 100, height: 50 })
  })

  test('grows to outlines past its left and top, which stay where they are on the page', async () => {
    const text = await shownInBoth({ stroke: PAST_TOP_LEFT, glyph: { x: 20, y: 30 } })
    expect(text.x).toBeCloseTo(20 - 13.3, 4)
    expect(text.y).toBeCloseTo(30 - 5.7, 4)
    expect(text.derivedTextGlyphs?.[0].x).toBeCloseTo(20 + 13.3, 4)
    expect(text.textPathBox).toMatchObject({ width: 100, height: 50 })
  })

  test('grows to outlines past its right and bottom, with its origin where it was', async () => {
    const text = await shownInBoth({ stroke: PAST_BOTTOM_RIGHT })
    expect(text).toMatchObject({ x: 20, y: 30, width: 116.5 })
    expect(text.height).toBeCloseTo(64.3, 4)
  })

  test('grows to a glyph by its font size', async () => {
    const text = await shownInBoth({ glyph: { x: -2, y: 48 } })
    expect(boxOf(text)).toEqual({ x: 14.5, y: 30, width: 105.5, height: 52.5 })
  })

  test.each([
    ['turned', { rotation: 30 }],
    ['turned to its side', { rotation: 90 }],
    ['turned and mirrored', { rotation: -50, flipX: true }],
    ['skewed', { rotation: 20, skew: 15 }]
  ])('grows along its own axes when %s, its lettering staying in place', async (_, turn) => {
    const upright = { type: 'TEXT' as const, flipX: false, flipY: false, rotation: 0, skew: 0 }
    const saved = getNodeLocalMatrix({ ...upright, ...turn, x: 20, y: 30, width: 100, height: 50 })
    const [m00, m01, m02, m10, m11, m12] = saved
    const glyph = { x: -30, y: 40 }
    const text = await shownInBoth({
      stroke: PAST_TOP_LEFT,
      glyph,
      fields: { transform: { m00, m01, m02, m10, m11, m12 } }
    })
    const [shown] = text.derivedTextGlyphs ?? []
    const [x, y] = Matrix.mapPoints(getNodeLocalMatrix(text), [shown.x, shown.y])
    const [savedX, savedY] = Matrix.mapPoints(saved, [glyph.x, glyph.y])
    expect(text.width).toBeGreaterThan(100)
    expect(x).toBeCloseTo(savedX, 3)
    expect(y).toBeCloseTo(savedY, 3)
  })

  test('holds the path box OpenPencil saved, unless it is no box', async () => {
    const box = { x: 5, y: 6, width: 80, height: 40 }
    const kept = await shownInBoth({ glyph: { x: -2, y: 30 }, fields: savedPathBox(box) })
    expect(kept.textPathBox).toEqual({ ...box, x: 10.5 })
    const flat = await shownInBoth({
      glyph: { x: -2, y: 30 },
      fields: savedPathBox({ ...box, width: 0 })
    })
    expect(flat.textPathBox).toEqual({ x: 5.5, y: 0, width: 100, height: 50 })
  })
})

test('a text on a path both readers show stretches with the frame a variable resizes', async () => {
  const text = await shownInBoth({ stroke: PAST_TOP_LEFT, glyph: { x: 20, y: 30 } }, 300)
  expect(text.x).toBeCloseTo((20 - 13.3) * 1.5, 4)
  expect(text.textPathBox?.width).toBeCloseTo(150, 4)
  expect(text.derivedTextGlyphs?.[0].scaleX).toBeCloseTo(1.5, 6)
})

test('a text on a path that binds another width takes it in both readers', async () => {
  const text = await shownInBoth({
    stroke: PAST_TOP_LEFT,
    glyph: { x: 20, y: 30 },
    fields: { variableConsumptionMap: boundTo({ WIDTH: OTHER_WIDTH }) }
  })
  expect(text.width).toBe(150)
})

test('a text whose path cannot be read takes its bound width, whatever path box is saved', async () => {
  const { width, textPathBox } = await shownInBoth({
    fields: {
      size: { x: 114, y: 50 },
      vectorData: undefined,
      variableConsumptionMap: boundTo({ WIDTH: SAME_WIDTH }),
      ...savedPathBox({ x: 14, y: 0, width: 100, height: 50 })
    }
  })
  expect({ width, textPathBox }).toEqual({ width: 100, textPathBox: null })
})

test.each([
  ['Figma saved', { size: { x: 100, y: 50 } }],
  [
    'OpenPencil saved',
    { size: { x: 114, y: 50 }, ...savedPathBox({ x: 14, y: 0, width: 100, height: 50 }) }
  ]
])('a text on a path that binds the width of its path keeps the box %s', async (_, fields) => {
  const lettering = { stroke: PAST_BOTTOM_RIGHT, glyph: { x: 20, y: 30 } }
  const unbound = await shownInBoth({ ...lettering, fields })
  const text = await shownInBoth({
    ...lettering,
    fields: { ...fields, variableConsumptionMap: boundTo({ WIDTH: SAME_WIDTH }) }
  })
  expect(text.width).toBeGreaterThan(114)
  expect(boxOf(text)).toEqual(boxOf(unbound))
})
