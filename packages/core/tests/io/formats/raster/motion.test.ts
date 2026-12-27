import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { renderNodesToPixels, withHeadlessExport } from '#core/io/formats/raster'
import { computeAllLayouts } from '#core/layout'

const linear = (from: number, to: number): KeyframeTrack => ({
  operation: 'SET',
  keyframes: [
    { time: 0, value: { type: 'FLOAT', value: from }, easing: easingPreset('LINEAR') },
    { time: 1, value: { type: 'FLOAT', value: to }, easing: easingPreset('LINEAR') }
  ]
})

/** A white 100 × 20 frame whose black 10 × 10 square moves 80 px right and fades in over 1 s. */
function scene() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, {
    width: 100,
    height: 20,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 0,
    y: 5,
    width: 10,
    height: 10,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { 'motion/translationX': linear(0, 80), opacity: linear(0, 1) }
  })
  return { graph, pageId, frameId: frame.id }
}

/** The red channel at (x, 10) of the frame drawn `time` seconds in, or as it is. */
async function redAlong(time: number | undefined, xs: number[]): Promise<number[]> {
  const { graph, pageId, frameId } = scene()
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [frameId], {
      scale: 1,
      ...(time !== undefined && { time })
    })
  )
  if (!pixels) throw new Error('Nothing drawn')
  return xs.map((x) => pixels.data[(10 * pixels.width + x) * 4])
}

test('an export at a moment draws the layers as their keyframes have them then', async () => {
  // At the start the square is clear; halfway it is half faded 40 px along; at the end it is
  // solid black 80 px along.
  expect(await redAlong(0, [5])).toEqual([255])
  const [start, middle] = await redAlong(0.5, [5, 45])
  expect(start).toBe(255)
  expect(middle).toBeGreaterThan(120)
  expect(middle).toBeLessThan(136)
  expect(await redAlong(1, [45, 85])).toEqual([255, 0])
})

test('an export without a moment draws the layers as they are, unmoved and solid', async () => {
  expect(await redAlong(undefined, [5, 45])).toEqual([0, 255])
})

test('a timed export measures the layer as it is at that moment', async () => {
  // Stored invisible, it fades in by its keyframes: the export at the end draws it.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const square = graph.createNode('RECTANGLE', pageId, {
    width: 10,
    height: 10,
    opacity: 0,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { opacity: linear(0, 1) }
  })
  const draw = (time?: number) =>
    withHeadlessExport(async (renderer, ck) =>
      renderNodesToPixels(ck, renderer, graph, pageId, [square.id], {
        scale: 1,
        ...(time !== undefined && { time })
      })
    )
  expect(await draw()).toBeNull()
  const pixels = await draw(1)
  if (!pixels) throw new Error('Nothing drawn')
  const at = (5 * pixels.width + 5) * 4
  expect(Array.from(pixels.data.slice(at, at + 4))).toEqual([0, 0, 0, 255])
})

test('a layer exported apart from its turned parent moves along that parent’s axes', async () => {
  // A quarter turn makes the parent's x axis the page's y axis: the square moves down by 20.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const parent = graph.createNode('FRAME', pageId, { width: 100, height: 100, rotation: 90 })
  const square = graph.createNode('RECTANGLE', parent.id, {
    width: 10,
    height: 10,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { 'motion/translationX': linear(20, 20) }
  })
  const exported = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [square.id], { scale: 1, time: 0.5 })
  )
  if (!exported) throw new Error('Nothing drawn')
  // The export frames the square where it moved to, so the square fills it.
  const at = (5 * exported.width + 5) * 4
  expect(Array.from(exported.data.slice(at, at + 4))).toEqual([255, 0, 0, 255])
})

test('a layer its timeline widens under a turned parent fills the export of that moment', async () => {
  // Turned a quarter, the parent lays the square's widening along the page's y axis: 10 × 20.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const parent = graph.createNode('FRAME', pageId, { width: 100, height: 100, rotation: 90 })
  const square = graph.createNode('RECTANGLE', parent.id, {
    width: 10,
    height: 10,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { width: linear(20, 20) }
  })
  const exported = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [square.id], { scale: 1, time: 0.5 })
  )
  if (!exported) throw new Error('Nothing drawn')
  expect([exported.width, exported.height]).toEqual([10, 20])
  for (const [x, y] of [
    [1, 1],
    [8, 1],
    [1, 18],
    [8, 18]
  ]) {
    const at = (y * exported.width + x) * 4
    expect(Array.from(exported.data.slice(at, at + 4))).toEqual([255, 0, 0, 255])
  }
})

/** A row whose padding and spacing grow by 100 over 1 s, holding two black 40 px squares. */
function animatedRow() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const row = graph.createNode('FRAME', pageId, {
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { paddingLeft: linear(0, 100), itemSpacing: linear(0, 100) }
  })
  for (let index = 0; index < 2; index++)
    graph.createNode('RECTANGLE', row.id, {
      width: 40,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
  computeAllLayouts(graph)
  return { graph, pageId, row }
}

/** The red channel along the row's squares, exporting `nodeIds` 0.5 s in. */
async function rowRedAt(graph: SceneGraph, pageId: string, nodeIds: string[]) {
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, nodeIds, { scale: 1, time: 0.5 })
  )
  if (!pixels) throw new Error('Nothing drawn')
  const red = (x: number) => pixels.data[(20 * pixels.width + x) * 4]
  return [45, 55, 85, 95, 135, 145, 175, 185].map(red)
}

test('an auto layout lays its children out again as its padding and spacing animate', async () => {
  // Figma's export of this row at 0.5 s (2026-12-01): squares at x 50 and 140.
  const { graph, pageId, row } = animatedRow()
  expect(await rowRedAt(graph, pageId, [row.id])).toEqual([255, 0, 0, 255, 255, 0, 0, 255])
  // The document keeps its layout as it was.
  expect(graph.getChildren(row.id).map((child) => child.x)).toEqual([0, 40])
})

test('a layer exported with the auto layout holding it is placed by that layout', async () => {
  const { graph, pageId, row } = animatedRow()
  // The square animates too, so its own motion is there to stand in for the row's.
  graph.updateNode(row.childIds[0], { keyframeTracks: { opacity: linear(1, 1) } })
  const nodeIds = [row.id, ...row.childIds]
  expect(await rowRedAt(graph, pageId, nodeIds)).toEqual([255, 0, 0, 255, 255, 0, 0, 255])
})

test('a layer’s motion preset plays in an export as Figma plays it', async () => {
  // Figma's position preset a fifth of the way through: 200 px back, Ease out at 0.308.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, {
    width: 400,
    height: 20,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 200,
    y: 5,
    width: 10,
    height: 10,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    motionPresets: [{ kind: 'position', settings: {}, offset: 0 }]
  })
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [frame.id], { scale: 1, time: 0.1 })
  )
  if (!pixels) throw new Error('Nothing drawn')
  const red = (x: number) => pixels.data[(10 * pixels.width + x) * 4]
  // The square's left edge is at 200 - 200 × (1 - 0.308) ≈ 62.
  expect([58, 66, 70, 76].map(red)).toEqual([255, 0, 0, 255])
})

test('a layer exported apart from its auto layout is laid out among the siblings it leaves', async () => {
  // A 300 px row holds a fixed 100 px layer and a 200 px filling frame that centres a square.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const row = graph.createNode('FRAME', pageId, {
    width: 300,
    height: 40,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  graph.createNode('RECTANGLE', row.id, { width: 100, height: 40 })
  const fill = graph.createNode('FRAME', row.id, {
    width: 200,
    height: 40,
    layoutGrow: 1,
    layoutMode: 'HORIZONTAL',
    primaryAxisAlign: 'CENTER',
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { paddingTop: linear(0, 0) }
  })
  graph.createNode('RECTANGLE', fill.id, {
    width: 20,
    height: 20,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  computeAllLayouts(graph)
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [fill.id], { scale: 1, time: 0.5 })
  )
  if (!pixels) throw new Error('Nothing drawn')
  // Centred in 200 px, the square spans x 90–110 of the export.
  expect(pixels.width).toBe(200)
  const red = (x: number) => pixels.data[(10 * pixels.width + x) * 4]
  expect([85, 100, 115].map(red)).toEqual([255, 0, 255])
})

test('selected layers that share an auto layout move each other in an export', async () => {
  // A hugging row holds a red square that widens from 40 to 60 and a black one after it.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const row = graph.createNode('FRAME', pageId, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  const widening = graph.createNode('RECTANGLE', row.id, {
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    keyframeTracks: { width: linear(60, 60) }
  })
  const after = graph.createNode('RECTANGLE', row.id, {
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  computeAllLayouts(graph)
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [widening.id, after.id], {
      scale: 1,
      time: 0.5
    })
  )
  if (!pixels) throw new Error('Nothing drawn')
  // The red square spans x 0–60 and the black one 60–100.
  expect(pixels.width).toBe(100)
  const red = (x: number) => pixels.data[(20 * pixels.width + x) * 4]
  expect([50, 70, 95].map(red)).toEqual([255, 0, 0])
})

test('a filling layer exported alone is sized against the animated layers beside it', async () => {
  // A 300 px row: a 100 px sibling that widens to 120, and a filling frame left 180 px.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const row = graph.createNode('FRAME', pageId, {
    width: 300,
    height: 40,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  graph.createNode('RECTANGLE', row.id, {
    width: 100,
    height: 40,
    keyframeTracks: { width: linear(120, 120) }
  })
  const fill = graph.createNode('FRAME', row.id, {
    width: 200,
    height: 40,
    layoutGrow: 1,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  computeAllLayouts(graph)
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [fill.id], { scale: 1, time: 0.5 })
  )
  expect(pixels?.width).toBe(180)
})

test('a still layer exported apart from its parent follows where layout moves the parent', async () => {
  // A 400 px row centres a hugging frame: a still red square, then one that widens 40 to 60,
  // which moves the frame 10 left. A black marker at the page's corner frames the export.
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const marker = graph.createNode('RECTANGLE', pageId, {
    width: 10,
    height: 10,
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const row = graph.createNode('FRAME', pageId, {
    y: 100,
    width: 400,
    height: 40,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    primaryAxisAlign: 'CENTER'
  })
  const holder = graph.createNode('FRAME', row.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  const still = graph.createNode('RECTANGLE', holder.id, {
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  graph.createNode('RECTANGLE', holder.id, {
    width: 40,
    height: 40,
    keyframeTracks: { width: linear(60, 60) }
  })
  computeAllLayouts(graph)
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [marker.id, still.id], {
      scale: 1,
      time: 0.5
    })
  )
  if (!pixels) throw new Error('Nothing drawn')
  // The frame sits at x 150, so the still square spans x 150–190.
  expect(pixels.width).toBe(190)
  const red = (x: number) => pixels.data[(120 * pixels.width + x) * 4]
  expect([152, 188].map(red)).toEqual([255, 255])
})

test('a layer turning inside a faded frame no bigger than it draws past that frame', async () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const root = graph.createNode('FRAME', pageId, { width: 100, height: 100, fills: [] })
  const faded = graph.createNode('FRAME', root.id, {
    x: 35,
    y: 42,
    width: 30,
    height: 16,
    fills: [],
    opacity: 0.5
  })
  const turning = graph.createNode('FRAME', faded.id, {
    width: 30,
    height: 16,
    fills: [],
    keyframeTracks: { 'motion/rotation': linear(0, 90) }
  })
  graph.createNode('RECTANGLE', turning.id, {
    width: 30,
    height: 16,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, pageId, [root.id], { scale: 1, time: 1 })
  )
  if (!pixels) throw new Error('Nothing drawn')
  // Turned a quarter, the layer stands 30 px tall about the faded frame's centre, at (50, 50).
  const alpha = (x: number, y: number) => pixels.data[(y * pixels.width + x) * 4 + 3]
  expect(alpha(50, 37)).toBeGreaterThan(0)
  expect(alpha(50, 62)).toBeGreaterThan(0)
})
