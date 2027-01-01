import { describe, expect, test } from 'bun:test'

import type { TransformOrigin } from '#scene-graph/transform3d'
import { transformInSpace, type Mat4 } from '#scene-graph/transform3d/space'

import {
  parseCSSLayerTransform,
  parseCSSOriginDepth,
  transformOriginFromCSS,
  type CSSTransformStyle
} from '@open-pencil/scene-graph/css'

const BOX = { width: 100, height: 50 }

const read = (transform: string, rest: CSSTransformStyle = {}) =>
  parseCSSLayerTransform({ transform, ...rest }, BOX)

/** What a layer's 3D transform does to a point of space, its settings left at their defaults. */
function inSpace(transform: string): Mat4 {
  const space = read(transform)?.space
  if (!space) throw new Error(`${transform} has no 3D transform`)
  return transformInSpace({ ...space, backfaceVisible: true, visible: true })
}

describe('a CSS transform that turns a layer out of the plane', () => {
  test('is the fixed order where it is written in it', () => {
    expect(
      read('translateZ(20px) rotateX(10deg) rotateY(-30deg) rotateZ(0.25turn)')?.space
    ).toEqual({ type: 'FIXED_ORDER', translateZ: 20, rotateX: 10, rotateY: -30, rotateZ: 90 })
    expect(read('', { rotate: 'y 30deg' })?.space).toMatchObject({ rotateY: 30 })
    expect(read('', { rotate: '-1 0 0 30deg' })?.space).toMatchObject({ rotateX: -30 })
  })

  test('leaves what comes before the turn to the place of the layer', () => {
    const turned = read('translate(50%, 10px) rotate(90deg) translateZ(5px) rotateX(20deg)')
    turned?.plane.forEach((value, at) =>
      expect(value).toBeCloseTo([0, -1, 50, 1, 0, 10, 0, 0, 1][at])
    )
    expect(turned?.space).toMatchObject({ type: 'FIXED_ORDER', translateZ: 5, rotateX: 20 })
  })

  test('takes a last move as the place the layer turns from', () => {
    const moved = read('rotateY(45deg) translateX(30px)')
    expect(moved?.space).toMatchObject({ type: 'FIXED_ORDER', rotateY: 45 })
    expect(moved?.offset).toEqual({ x: 30, y: 0 })
    expect(moved?.plane).toEqual([1, 0, 30, 0, 1, 0, 0, 0, 1])
  })

  test('keeps any other order as it is written', () => {
    expect(read('perspective(400px) rotateY(45deg) translateZ(60px)')?.space).toEqual({
      type: 'FREEFORM',
      functions: [
        { type: 'PERSPECTIVE', distance: 400 },
        { type: 'ROTATE_Y', angle: 45 },
        { type: 'TRANSLATE_Z', offset: 60 }
      ]
    })
    expect(read('scale(2) rotateX(30deg)')).toMatchObject({
      plane: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      space: { type: 'FREEFORM', functions: [{ type: 'MATRIX_3D' }, { type: 'ROTATE_X' }] }
    })
  })

  test('reads a matrix3d by its columns', () => {
    const matrix = 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.0025, 0, 0, 100, 0.75)'
    expect(inSpace(matrix)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 100, 0, 0, -0.0025, 0.75])
  })

  test('turns about a slanted axis as CSS does', () => {
    // A third of a turn about the diagonal takes each axis to the next.
    const turned = inSpace('rotate3d(1, 1, 1, 120deg)')
    const next = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]
    turned.forEach((value, at) => expect(value).toBeCloseTo(next[at]))
  })

  test('goes around an origin in front of the element', () => {
    expect(parseCSSLayerTransform({ transform: 'rotateY(90deg)' }, BOX, -50)?.space).toEqual({
      type: 'FREEFORM',
      functions: [
        { type: 'TRANSLATE_Z', offset: -50 },
        { type: 'ROTATE_Y', angle: 90 },
        { type: 'TRANSLATE_Z', offset: 50 }
      ]
    })
  })
})

describe('a CSS transform that keeps a layer on the plane', () => {
  test('has nothing for the layer to turn by', () => {
    for (const value of [
      '',
      'none',
      'translateZ(0)',
      'rotate(20deg) scale(1.2)',
      'scale3d(2, 2, 2)'
    ])
      expect(read(value)?.space).toBeNull()
  })

  test('keeps a depth, which perspective around it shows, with a scale', () => {
    expect(read('translateZ(30px) scale(1.5)')).toMatchObject({
      plane: [1.5, 0, 0, 0, 1.5, 0, 0, 0, 1],
      space: { type: 'FIXED_ORDER', translateZ: 30 }
    })
  })
})

test('an unreadable function leaves the whole transform unread', () => {
  for (const value of [
    'rotateX(30)',
    'perspective(-1px)',
    'translateZ(10%)',
    'rotateX(1deg) spin()'
  ])
    expect(read(value)).toBeNull()
})

describe('a CSS origin as a layer keeps it', () => {
  test.each<[string | undefined, TransformOrigin | null]>([
    [undefined, null],
    ['center', null],
    ['50px 25px', null],
    ['left', { x: { unit: 'PERCENT', value: 0 }, y: { unit: 'PERCENT', value: 50 } }],
    ['20% 10px', { x: { unit: 'PERCENT', value: 20 }, y: { unit: 'PIXELS', value: 10 } }],
    ['100px 0px', { x: { unit: 'PIXELS', value: 100 }, y: { unit: 'PERCENT', value: 0 } }]
  ])('%s', (value, expected) => {
    expect(transformOriginFromCSS(value, BOX)).toEqual(expected)
  })

  test('says how far in front of its element it is', () => {
    expect(parseCSSOriginDepth('left top -40px')).toBe(-40)
    expect(parseCSSOriginDepth('left top')).toBe(0)
  })
})
