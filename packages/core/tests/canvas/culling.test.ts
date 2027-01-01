import { describe, expect, mock, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { expectDefined } from '@open-pencil/test-support/assert'
import { firstPageId } from '@open-pencil/test-support/scene'

import { createRendererImages } from '#core/canvas/images/state'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { RenderedBoundsCache } from '#core/canvas/renderer/visual-bounds'
import { renderNode } from '#core/canvas/scene'

import { asCanvas, asRenderer } from './helpers'

function createCanvas() {
  return {
    save: mock(() => undefined),
    restore: mock(() => undefined),
    restoreToCount: mock(() => undefined),
    translate: mock(() => undefined),
    concat: mock((_matrix: Mat3) => undefined),
    rotate: mock(() => undefined),
    scale: mock(() => undefined),
    saveLayer: mock(() => undefined),
    clipRect: mock(() => undefined),
    clipRRect: mock(() => undefined)
  }
}

function createRenderer() {
  const rendered: string[] = []
  const renderer = {
    drawCounts: { nodes: 0, culled: 0 },
    images: createRendererImages(),
    renderedBounds: new RenderedBoundsCache(),
    worldViewport: { x: 900, y: 900, w: 300, h: 300 },
    opacityPaint: { setAlphaf: mock(() => undefined) },
    effectLayerPaint: {
      setImageFilter: mock(() => undefined),
      setColorFilter: mock(() => undefined),
      setBlendMode: mock(() => undefined)
    },
    ck: {
      BlendMode: { SrcOver: 'SrcOver' },
      LTRBRect: mock((left: number, top: number, right: number, bottom: number) => [
        left,
        top,
        right,
        bottom
      ]),
      ClipOp: { Intersect: 'Intersect' }
    },
    getCachedBlur: mock(() => null),
    renderShape: mock((_canvas, node) => {
      rendered.push(node.id)
    }),
    renderSection: mock((_canvas, node) => {
      rendered.push(node.id)
    }),
    renderComponentSet: mock((_canvas, node) => {
      rendered.push(node.id)
    }),
    renderNode(...args: Parameters<SkiaRenderer['renderNode']>) {
      renderNode(asRenderer(this), ...args)
    }
  }
  return { renderer: asRenderer(renderer), rendered }
}

describe('canvas culling', () => {
  test('uses accumulated absolute position for nested children', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      x: 1000,
      y: 1000,
      width: 200,
      height: 200
    })
    const text = graph.createNode('TEXT', frame.id, {
      x: 0,
      y: 0,
      width: 100,
      height: 24,
      text: 'Visible nested text'
    })
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, frame.id, {})

    expect(rendered).toContain(frame.id)
    expect(rendered).toContain(text.id)
    expect(renderer.drawCounts.culled).toBe(0)
  })

  // Figma 126 lets a bottom-aligned text's lines run up past its box: a 20 px line in a 12 px box.
  test('keeps a text whose lines reach up into the viewport from a box below it', () => {
    const graph = new SceneGraph()
    const lines = { width: 100, height: 12, text: 'Line', derivedTextHeight: 20 }
    const bottom = graph.createNode('TEXT', firstPageId(graph), {
      ...lines,
      x: 1000,
      y: 1205,
      textAlignVertical: 'BOTTOM'
    })
    const top = graph.createNode('TEXT', firstPageId(graph), {
      ...lines,
      x: 1000,
      y: 1205,
      textAlignVertical: 'TOP'
    })
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, bottom.id, {})
    renderNode(renderer, asCanvas(createCanvas()), graph, top.id, {})

    expect(rendered).toEqual([bottom.id])
    expect(renderer.drawCounts.culled).toBe(1)
  })

  test('keeps a flipped text whose lines reach down into the viewport from a box above it', () => {
    const graph = new SceneGraph()
    const lines = {
      width: 100,
      height: 12,
      text: 'Line',
      derivedTextHeight: 20,
      x: 1000,
      y: 885,
      textAlignVertical: 'BOTTOM'
    } as const
    const flipped = graph.createNode('TEXT', firstPageId(graph), { ...lines, flipY: true })
    const upright = graph.createNode('TEXT', firstPageId(graph), lines)
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, flipped.id, {})
    renderNode(renderer, asCanvas(createCanvas()), graph, upright.id, {})

    expect(rendered).toEqual([flipped.id])
    expect(renderer.drawCounts.culled).toBe(1)
  })

  test('uses world bounds for children of transformed instances', () => {
    const graph = new SceneGraph()
    const instance = graph.createNode('INSTANCE', firstPageId(graph), {
      x: 1000,
      y: 1000,
      width: 100,
      height: 800,
      rotation: 90
    })
    const connector = graph.createNode('VECTOR', instance.id, {
      x: 0,
      y: 700,
      width: 100,
      height: 20
    })
    const { renderer, rendered } = createRenderer()
    renderer.worldViewport = { x: 700, y: 1300, w: 300, h: 300 }

    renderNode(renderer, asCanvas(createCanvas()), graph, instance.id, {})

    expect(rendered).toContain(connector.id)
    expect(renderer.drawCounts.culled).toBe(0)
  })

  test('a layer under one a playing timeline turns is culled where the turn takes it', () => {
    const graph = new SceneGraph()
    // The frame's centre is (1150, 1100): a half turn brings its child from x 1220–1240, past the
    // viewport's right edge at 1200, to x 1060–1080.
    const frame = graph.createNode('FRAME', firstPageId(graph), {
      x: 1050,
      y: 1000,
      width: 200,
      height: 200,
      clipsContent: false
    })
    const child = graph.createNode('RECTANGLE', frame.id, { x: 170, y: 0, width: 20, height: 20 })
    const { renderer, rendered } = createRenderer()
    renderNode(renderer, asCanvas(createCanvas()), graph, frame.id, {
      playing: true,
      motion: new Map([
        [frame.id, { fields: {}, transform: { x: 0, y: 0, rotation: 180, scaleX: 1, scaleY: 1 } }]
      ])
    })
    expect(rendered).toContain(child.id)
  })

  test('a layer holding one a playing timeline moves into view is not culled by its own place', () => {
    const graph = new SceneGraph()
    // Stored at x 0–100, left of the viewport at 900–1200, the group's child moves 1000 right.
    const group = graph.createNode('FRAME', firstPageId(graph), {
      x: 0,
      y: 1000,
      width: 100,
      height: 100,
      clipsContent: false
    })
    const child = graph.createNode('RECTANGLE', group.id, { width: 20, height: 20 })
    const { renderer, rendered } = createRenderer()
    renderNode(renderer, asCanvas(createCanvas()), graph, group.id, {
      playing: true,
      motion: new Map([
        [child.id, { fields: {}, transform: { x: 1000, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } }]
      ])
    })
    expect(rendered).toContain(child.id)
  })

  test('culling follows an ancestor rotation preview before the graph commits', () => {
    const graph = new SceneGraph()
    const instance = graph.createNode('INSTANCE', firstPageId(graph), {
      x: 1000,
      y: 1000,
      width: 100,
      height: 800
    })
    const connector = graph.createNode('VECTOR', instance.id, {
      x: 0,
      y: 700,
      width: 100,
      height: 20
    })
    const { renderer, rendered } = createRenderer()
    renderer.worldViewport = { x: 700, y: 1300, w: 300, h: 300 }
    renderNode(renderer, asCanvas(createCanvas()), graph, instance.id, {
      rotationPreview: { nodeId: instance.id, angle: 90 }
    })
    expect(rendered).toContain(connector.id)
    expect(instance.rotation).toBe(0)
  })

  test('applies reflection before rotation like the scene transform matrix', () => {
    const graph = new SceneGraph()
    const vector = graph.createNode('VECTOR', firstPageId(graph), {
      width: 100,
      height: 50,
      rotation: 90,
      flipX: true
    })
    const { renderer } = createRenderer()
    renderer.worldViewport = { x: -100, y: -100, w: 300, h: 300 }
    const canvas = createCanvas()
    renderNode(renderer, asCanvas(canvas), graph, vector.id, {})

    const matrix = expectDefined(canvas.concat.mock.calls[0]?.[0], 'drawing transform')
    const start = Matrix.mapPoint(matrix, { x: 0, y: 0 })
    const end = Matrix.mapPoint(matrix, { x: 100, y: 50 })
    expect(start.x).toBeCloseTo(25, 9)
    expect(start.y).toBeCloseTo(-25, 9)
    expect(end.x).toBeCloseTo(75, 9)
    expect(end.y).toBeCloseTo(75, 9)
  })

  test('draws a layer outside the viewport whose shadow reaches into it', () => {
    const graph = new SceneGraph()
    const rectangle = graph.createNode('RECTANGLE', firstPageId(graph), {
      x: 800,
      y: 1000,
      width: 80,
      height: 80,
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.5 },
          offset: { x: 40, y: 0 },
          radius: 8,
          spread: 0,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, rectangle.id, {})

    expect(rendered).toContain(rectangle.id)
    expect(renderer.drawCounts.culled).toBe(0)
  })

  test('draws a layer outside the viewport whose outside stroke reaches into it', () => {
    const graph = new SceneGraph()
    const rectangle = graph.createNode('RECTANGLE', firstPageId(graph), {
      x: 880,
      y: 1000,
      width: 16,
      height: 16,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          weight: 10,
          align: 'OUTSIDE'
        }
      ]
    })
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, rectangle.id, {})

    expect(rendered).toContain(rectangle.id)
  })

  test('culls a group whose layers all lie outside the viewport, without visiting them', () => {
    const graph = new SceneGraph()
    const group = graph.createNode('GROUP', firstPageId(graph), {
      x: 0,
      y: 0,
      width: 200,
      height: 200
    })
    for (const x of [0, 100]) {
      graph.createNode('RECTANGLE', group.id, { x, y: 0, width: 100, height: 200 })
    }
    const { renderer, rendered } = createRenderer()

    renderNode(renderer, asCanvas(createCanvas()), graph, group.id, {})

    expect(rendered).toEqual([])
    expect(renderer.drawCounts).toEqual({ nodes: 1, culled: 1 })
  })
})
