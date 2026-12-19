import { afterAll, expect, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { colorToFill, rgba255ToColor } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createOffscreenRenderer } from '#core/canvas/renderer/offscreen'
import { renderNodesToPixels } from '#core/io/formats/raster/render'

const ck = await getCanvasKit()
const renderer = expectDefined(await createOffscreenRenderer(ck))
afterAll(() => renderer.destroy())

function solid(r: number, g: number, b: number, opacity = 1): Fill {
  return { ...colorToFill(rgba255ToColor(r, g, b)), opacity }
}

const ground = solid(230, 233, 237)
const tint = solid(0, 0, 0, Math.fround(0.6))
const green = solid(41, 211, 102)

function fixture(fraction = Math.fround(0.1), across = false) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const measure = Math.fround(24 + fraction)
  const box = (length: number, origin = 0) =>
    across ? { x: origin, width: length, height: 16 } : { y: origin, width: 16, height: length }
  const root = graph.createNode('FRAME', page.id, {
    ...box(measure),
    x: 13.5,
    y: -7.25,
    clipsContent: true,
    fills: [ground]
  })
  const footer = graph.createNode('FRAME', root.id, {
    ...box(8, measure - 8),
    clipsContent: false,
    fills: [ground]
  })
  const cover = graph.createNode('FRAME', root.id, {
    ...box(measure),
    clipsContent: true,
    fills: [tint]
  })
  const render = (scale = 2, time?: number) => {
    const result = expectDefined(
      renderNodesToPixels(ck, renderer, graph, page.id, [root.id], {
        scale,
        useAbsoluteBounds: true,
        time
      })
    )
    const pixel = (offset = 0, along = 4) => {
      const x = across ? result.width - 1 - offset : along,
        y = across ? along : result.height - 1 - offset
      const start = 4 * (y * result.width + x)
      return Array.from(result.data.subarray(start, start + 4))
    }
    return { ...result, pixel }
  }
  return { graph, root, footer, cover, measure, render, box }
}

for (const across of [false, true]) {
  test(`one coverage for overlapping fills at a fractional ${across ? 'right' : 'bottom'} clip`, () => {
    const { graph, root, footer, measure, render } = fixture(undefined, across)
    const state = [root.width, root.height, footer.x, footer.y, graph.nodes.size]
    const image = render()
    expect(across ? image.width : image.height).toBe(Math.ceil(measure * 2))
    expect(image.pixel(1)).toEqual([92, 93, 95, 255])
    // Skia clips use subpixel area along X, four scan samples along Y. The bottom
    // reference is a measured Figma export; X has only a geometric control.
    const edge = image.pixel()
    if (across) {
      expect(edge[3]).toBe(Math.round(255 * (measure * 2 - Math.floor(measure * 2))))
      for (const [i, v] of image.pixel(1).slice(0, 3).entries())
        expect(Math.abs(((edge[i] - v) * edge[3]) / 255)).toBeLessThanOrEqual(1)
    } else expect(edge).toEqual([92, 92, 96, 64])
    expect(render().data).toEqual(image.data)
    expect([root.width, root.height, footer.x, footer.y, graph.nodes.size]).toEqual(state)
  })
}

test('a rounded canvas translation still shares the edge at 3x', () => {
  const { graph, root, render } = fixture()
  const reference = render(3)
  graph.updateNode(root.id, { x: Math.fround(13.1) })
  expect(render(3).pixel()).toEqual(reference.pixel())
})

test('retains a very small fractional remainder and the opaque side of a nearly full sample', () => {
  const thin = fixture(1 / 64).render()
  expect(thin.pixel()[3]).toBe(8)
  expect(thin.pixel(1)).toEqual([92, 93, 95, 255])
  expect(
    fixture(31 / 64)
      .render()
      .pixel()[3]
  ).toBeGreaterThan(240)
  expect(fixture(0).render().pixel()).toEqual([92, 93, 95, 255])
})

test('an independent edge in the same footprint and an unclipped frame retain their coverage', () => {
  const { graph, root, measure, render, box } = fixture()
  graph.createNode('RECTANGLE', root.id, { ...box(measure - 0.04), fills: [green] })
  // A timed export uses the normal raster path, even for this static scene.
  expect(render().data).toEqual(render(2, 0).data)
  graph.updateNode(root.id, { clipsContent: false })
  expect(render().data).toEqual(render(2, 0).data)
})

test('nested artwork partitions the edge; distinct geometry retains its own coverage', () => {
  const { graph, footer, render } = fixture()
  const container = graph.createNode('FRAME', footer.id, {
    x: 8,
    width: 8,
    height: 8,
    clipsContent: false,
    fills: []
  })
  graph.createNode('RECTANGLE', container.id, { width: 8, height: 7.96, fills: [green] })
  const image = render()
  expect(image.pixel(0, 26)).toEqual(render(2, 0).pixel(0, 26))
  expect(image.pixel(0, 4)).toEqual([92, 92, 96, 64])
})

function clippedStripes(scale: number, turned = false, stroke = false) {
  const scene = fixture(0.2 / scale)
  const { graph, footer } = scene
  const group = graph.createNode('GROUP', footer.id, { x: 2, width: 12, height: 8, fills: [] })
  const crop = graph.createNode('FRAME', group.id, {
    x: 2,
    width: 8,
    height: 8,
    rotation: turned ? 90 : 0,
    clipsContent: true,
    fills: []
  })
  const rect = (width: number, height: number) => [
    {
      windingRule: 'NONZERO' as const,
      commandsBlob: encodePathCommandsBlob([
        { type: 'M', x: 0, y: 0 },
        { type: 'L', x: width, y: 0 },
        // The FIG outline encoder takes font-space coordinates (positive Y up).
        { type: 'L', x: width, y: -height },
        { type: 'L', x: 0, y: -height },
        { type: 'Z' }
      ])
    }
  ]
  const maskSize = turned ? { width: 8, height: 4 } : { width: 4, height: 8 }
  const mask = graph.createNode('GROUP', crop.id, {
    ...maskSize,
    isMask: true,
    maskType: 'VECTOR',
    fills: []
  })
  graph.createNode('VECTOR', mask.id, {
    ...maskSize,
    fills: [ground],
    fillGeometry: rect(maskSize.width, maskSize.height)
  })
  const size = turned ? { width: 12, height: 8 } : { width: 8, height: 12 }
  const geometry = rect(size.width, size.height)
  const ink = graph.createNode('VECTOR', crop.id, {
    ...size,
    fills: stroke ? [] : [green],
    fillGeometry: stroke ? [] : geometry,
    strokes: stroke ? [{ ...green, weight: 2, align: 'CENTER', cap: 'NONE' }] : [],
    strokeGeometry: stroke ? geometry : []
  })
  return { ...scene, crop, group, ink }
}

for (const scale of [1, 2, 3]) {
  test(`a vector mask and the coincident outer crop share coverage at ${scale}x`, () => {
    const { render, graph, crop, ink } = clippedStripes(scale)
    const before = [graph.nodes.size, crop.height, ink.height, renderer.worldViewport]
    const normal = render(scale, 0)
    const image = render(scale)
    const stripe = 6 * scale
    const gap = 10 * scale
    expect(image.pixel(1, stripe)).toEqual([16, 84, 41, 255])
    expect(image.pixel(1, gap)).toEqual([92, 93, 95, 255])
    expect(image.pixel(0, stripe)).toEqual([16, 84, 40, 64])
    expect(image.pixel(0, gap)).toEqual([92, 92, 96, 64])
    const end = (image.height - 1) * image.width * 4
    expect(image.data.subarray(0, end)).toEqual(normal.data.subarray(0, end))
    expect([graph.nodes.size, crop.height, ink.height, renderer.worldViewport]).toEqual(before)
    expect(render(scale).data).toEqual(image.data)
  })
}

for (const [turned, stroke] of [
  [true, false],
  [false, true],
  [true, true]
]) {
  test(`replays a shared vector boundary in device axes (quarter turn: ${turned}, stored stroke: ${stroke})`, () => {
    const { render } = clippedStripes(2, turned, stroke)
    const image = render(),
      normal = render(2, 0)
    const stripe = turned ? 20 : 12,
      gap = turned ? 12 : 20
    expect(image.pixel(1, stripe)).toEqual([16, 84, 41, 255])
    expect(image.pixel(1, gap)).toEqual([92, 93, 95, 255])
    expect(image.pixel(0, stripe)).toEqual([16, 84, 40, 64])
    expect(image.pixel(0, gap)).toEqual([92, 92, 96, 64])
    const end = (image.height - 1) * image.width * 4
    expect(image.data.subarray(0, end)).toEqual(normal.data.subarray(0, end))
  })
}

test('a distinct inner crop or an intervening opacity layer keeps the normal independent-edge pass', () => {
  for (const kind of [
    'shorter',
    'opacity',
    'blend',
    'radius',
    'oblique',
    'fractional',
    'region',
    'unbacked'
  ]) {
    const { graph, group, crop, ink, render } = clippedStripes(2)
    if (kind === 'shorter') graph.updateNode(crop.id, { height: 7.96 })
    if (kind === 'opacity') graph.updateNode(group.id, { opacity: 0.5 })
    if (kind === 'blend') graph.updateNode(ink.id, { blendMode: 'MULTIPLY' })
    if (kind === 'radius') graph.updateNode(crop.id, { cornerRadius: 2 })
    if (kind === 'oblique') graph.updateNode(crop.id, { rotation: -3 })
    if (kind === 'fractional') graph.updateNode(crop.id, { rotation: 0.02 })
    if (kind === 'region')
      graph.updateNode(ink.id, {
        vectorNetwork: {
          vertices: [],
          segments: [],
          regions: [{ windingRule: 'NONZERO', loops: [], fills: [{ ...green, type: 'IMAGE' }] }]
        }
      })
    if (kind === 'unbacked')
      graph.updateNode(ink.id, {
        strokes: [{ ...ground, align: 'CENTER', weight: 2 }],
        strokeGeometry: []
      })
    const image = render(),
      normal = render(2, 0)
    expect(image.pixel(0, 12)).toEqual(normal.pixel(0, 12))
    expect(image.pixel(0, 4)).toEqual([92, 92, 96, 64])
  }
})

test('removing the tint retains the shared coverage rather than multiplying the two backgrounds', () => {
  const { graph, cover, render } = fixture()
  graph.updateNode(cover.id, { visible: false })
  expect(render().pixel()).toEqual([231, 231, 235, 64])
})

test('translucent layers do not acquire an opaque backing when their edges coincide', () => {
  const { graph, root, footer, render } = fixture()
  for (const node of [root, footer])
    graph.updateNode(node.id, { fills: [{ ...ground, opacity: 0.3 }] })
  const image = render()
  expect(image.pixel(1)[3]).toBeLessThan(255)
  expect(Math.abs(image.pixel()[3] - image.pixel(1)[3] / 4)).toBeLessThan(1.5)
})
