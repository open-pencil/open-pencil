import { describe, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { importLottie } from '#core/io/formats/lottie/import'
import { readLottieSource } from '#core/io/formats/lottie/source'

import { boxLayer, composition, fixed, moving, transform } from './cases'

const BLUE = [0.2, 0.3, 0.9]

function imported(file: unknown) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const { nodeId, warnings } = importLottie(graph, pageId, file, { name: 'File', x: 0, y: 0 })
  const all: SceneNode[] = []
  const walk = (id: string) => {
    for (const child of graph.getChildren(id)) {
      all.push(child)
      walk(child.id)
    }
  }
  walk(nodeId)
  return {
    graph,
    pageId,
    frame: expectDefined(graph.getNode(nodeId)),
    layers: all,
    features: warnings.map((warning) => warning.feature)
  }
}

/** A shape layer drawing `items` in a group with an unmoved transform. */
const shapeLayer = (items: unknown[], groupTransform: Record<string, unknown> = {}) => ({
  ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
  shapes: [{ ty: 'gr', it: [...items, { ty: 'tr', ...transform(groupTransform) }] }]
})

describe('a Lottie file the import cannot take as written', () => {
  test('layers whose parents lead back to them follow none', () => {
    const file = composition([
      boxLayer(1, BLUE, { p: fixed([40, 60]) }, { parent: 2 }),
      boxLayer(2, BLUE, { p: fixed([120, 60]) }, { parent: 1 })
    ])
    const { layers } = imported(file)
    expect(layers.filter((layer) => layer.type === 'VECTOR')).toHaveLength(2)
  })

  test('a composition that contains itself is left out, once', () => {
    const inside = { ty: 0, ind: 1, ip: 0, op: 60, st: 0, refId: 'loop', ks: transform() }
    const file = composition([inside], [{ id: 'loop', layers: [inside] }])
    expect(imported(file).features).toEqual(['layer-kind'])
  })

  test('nothing is left behind when a layer cannot be read', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const broken = {
      ty: 4,
      ind: 1,
      get ks(): unknown {
        throw new Error('unreadable')
      }
    }
    expect(() =>
      importLottie(graph, pageId, composition([broken]), { name: 'File', x: 0, y: 0 })
    ).toThrow('unreadable')
    expect(graph.getChildren(pageId)).toHaveLength(0)
  })

  test('a star with more points than any drawing shows is drawn with a bounded number', () => {
    const star = { ty: 'sr', sy: 1, pt: fixed(1e9), p: fixed([0, 0]), or: fixed(40), ir: fixed(20) }
    const file = composition([shapeLayer([star, { ty: 'fl', c: fixed(BLUE), o: fixed(100) }])])
    const vector = expectDefined(imported(file).layers.find((layer) => layer.type === 'VECTOR'))
    expect(expectDefined(vector.vectorNetwork).vertices.length).toBeLessThanOrEqual(2000)
  })

  test('a curved move timed far past the composition is sampled a bounded number of times', () => {
    const position = {
      a: 1,
      k: [
        { t: 0, s: [20, 60], o: { x: 0.3, y: 0 }, i: { x: 0.7, y: 1 }, to: [0, -60], ti: [0, -60] },
        { t: 1e12, s: [140, 60] }
      ]
    }
    const { layers } = imported(composition([boxLayer(1, BLUE, { p: position })]))
    const tracks = layers.flatMap((layer) => Object.values(layer.keyframeTracks))
    for (const track of tracks) expect(track.keyframes.length).toBeLessThanOrEqual(1201)
  })

  test('a path change timed far past the composition is sampled a bounded number of times', () => {
    const rectangle = {
      ty: 'rc',
      p: {
        a: 1,
        k: [
          { t: 0, s: [0, 0], o: { x: 0.4, y: 0 }, i: { x: 0.2, y: 1 } },
          { t: 3.6e6, s: [9, 0] }
        ]
      },
      s: {
        a: 1,
        k: [
          { t: 0, s: [10, 10], o: { x: 0.1, y: 0 }, i: { x: 0.9, y: 1 } },
          { t: 3.6e6, s: [20, 9] }
        ]
      },
      r: fixed(0)
    }
    const path = { ty: 'el', p: fixed([30, 0]), s: fixed([10, 10]) }
    const fill = { ty: 'fl', c: fixed(BLUE), o: fixed(100) }
    const { layers } = imported(composition([shapeLayer([rectangle, path, fill])]))
    const shape = expectDefined(layers.find((layer) => layer.keyframeTracks.shape)).keyframeTracks
      .shape
    expect(shape?.keyframes.length).toBeLessThanOrEqual(601)
  })

  test('a gradient whose stops are not all there is left out and reported', () => {
    const gradient = {
      ty: 'gf',
      t: 1,
      s: fixed([-20, 0]),
      e: fixed([20, 0]),
      o: fixed(100),
      g: { p: 3, k: fixed([0, 1, 0, 0]) }
    }
    const rectangle = { ty: 'rc', p: fixed([0, 0]), s: fixed([40, 20]), r: fixed(0) }
    const { layers, features } = imported(composition([shapeLayer([rectangle, gradient])]))
    expect(features).toContain('gradient')
    expect(layers.some((layer) => layer.fills.some((fill) => fill.type !== 'SOLID'))).toBe(false)
  })

  test('a still group that skews what it holds is reported', () => {
    const rectangle = { ty: 'rc', p: fixed([0, 0]), s: fixed([40, 20]), r: fixed(0) }
    const fill = { ty: 'fl', c: fixed(BLUE), o: fixed(100) }
    const file = composition([shapeLayer([rectangle, fill], { sk: fixed(20), sa: fixed(0) })])
    expect(imported(file).features).toContain('skew')
  })
})

describe('what a Lottie file leaves to defaults', () => {
  test('a composition that ends at frame 0 runs from its in point to there', () => {
    const file = {
      ...composition([boxLayer(1, BLUE, { p: fixed([80, 60]) })]),
      fr: 30,
      ip: -60,
      op: 0
    }
    expect(imported(file).frame.timeline?.duration).toBe(2)
  })

  test('an animation at under a frame a second is still marked as one', () => {
    const file = { ...composition([boxLayer(1, BLUE, { p: fixed([80, 60]) })]), fr: 0.5, op: 1 }
    expect(readLottie(imported(file).frame)).toMatchObject({ frameRate: 0.5 })
  })

  test('a trim whose end is left out ends where the path does', () => {
    const path = { ty: 'el', p: fixed([0, 0]), s: fixed([40, 40]) }
    const stroke = { ty: 'st', c: fixed(BLUE), o: fixed(100), w: fixed(4) }
    const trim = { ty: 'tm', s: moving([0], [50]), o: fixed(0), m: 1 }
    const { layers } = imported(composition([shapeLayer([path, stroke, trim])]))
    const trimmed = expectDefined(layers.find((layer) => layer.keyframeTracks['motion/trimEnd']))
    expect(trimmed.keyframeTracks['motion/trimEnd']?.keyframes[0]?.value).toEqual({
      type: 'FLOAT',
      value: 1
    })
  })

  test('a dashed stroke scaled with its group keeps its dashes in step with its path', () => {
    const path = { ty: 'el', p: fixed([0, 0]), s: fixed([30, 30]) }
    const stroke = {
      ty: 'st',
      c: fixed(BLUE),
      o: fixed(100),
      w: fixed(3),
      d: [
        { n: 'd', v: fixed(6) },
        { n: 'g', v: fixed(4) }
      ]
    }
    const { layers } = imported(composition([shapeLayer([path, stroke], { s: fixed([200, 200]) })]))
    const vector = expectDefined(layers.find((layer) => layer.type === 'VECTOR'))
    expect(vector.strokeWeight).toBe(6)
    expect(vector.strokes[0]).toMatchObject({ dashPattern: [12, 8] })
  })

  test('a box that holds its place while it grows jumps when the hold ends', () => {
    const ellipse = {
      ty: 'el',
      p: {
        a: 1,
        k: [
          { t: 0, s: [-30, 0], h: 1 },
          { t: 30, s: [30, 0] }
        ]
      },
      s: moving([20, 20], [50, 30])
    }
    const { layers } = imported(
      composition([shapeLayer([ellipse, { ty: 'fl', c: fixed(BLUE), o: fixed(100) }])])
    )
    const moved = expectDefined(
      layers.find((layer) => layer.keyframeTracks['motion/translationX'])?.keyframeTracks[
        'motion/translationX'
      ]
    )
    const jump = expectDefined(moved.keyframes.find((key) => Math.abs(key.time - 0.5) < 1e-9))
    expect(jump.easing).toMatchObject({ easing: 'HOLD' })
  })

  test('a .lottie archive is read without the files it holds for other players', () => {
    const animation = composition([boxLayer(1, BLUE, { p: fixed([80, 60]) })])
    const archive = zipSync({
      'manifest.json': strToU8(JSON.stringify({ version: '2', animations: [{ id: 'a' }] })),
      'a/a.json': strToU8(JSON.stringify(animation)),
      's/machine.json': strToU8('{}'),
      't/theme.json': strToU8('{}')
    })
    expect(readLottieSource(archive)?.animation).toMatchObject({ w: 160, h: 120 })
  })

  test('a sampled shape keeps a turn between its samples, and jumps where a turn is held', () => {
    const star = (turn: unknown) => ({
      ty: 'sr',
      sy: 1,
      pt: fixed(5),
      p: fixed([0, 0]),
      r: turn,
      or: fixed(40),
      ir: fixed(18)
    })
    const quick = {
      a: 1,
      k: [
        { t: 0, s: [0] },
        { t: 1, s: [180] },
        { t: 2, s: [0] },
        { t: 60, s: [0] }
      ]
    }
    const held = {
      a: 1,
      k: [
        { t: 0, s: [0], h: 1 },
        { t: 30, s: [180] },
        { t: 60, s: [180] }
      ]
    }
    const fill = { ty: 'fl', c: fixed(BLUE), o: fixed(100) }
    const shapeOf = (turn: unknown) => {
      const { layers } = imported(composition([shapeLayer([star(turn), fill])]))
      return expectDefined(layers.find((layer) => layer.keyframeTracks.shape)?.keyframeTracks.shape)
    }
    expect(shapeOf(quick).keyframes.some((key) => Math.abs(key.time - 1 / 60) < 1e-9)).toBe(true)
    const jump = expectDefined(
      shapeOf(held).keyframes.find((key) => Math.abs(key.time - 0.5) < 1e-9)
    )
    expect(jump.easing).toMatchObject({ easing: 'HOLD' })
  })
})
