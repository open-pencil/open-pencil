import { describe, expect, mock, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { Fill, SceneNode } from '@open-pencil/scene-graph'

import { applyFill } from '#core/canvas/fills/paint'

import { asRenderer } from './helpers'

function createRenderer() {
  // A real CanvasKit shader is a WASM handle the caller deletes once the paint holds it.
  const patternShader = { id: 'pattern-shader', delete: mock(() => undefined) }
  const picture = {
    makeShader: mock(() => patternShader),
    delete: mock(() => undefined)
  }
  const recorder = {
    beginRecording: mock(() => ({
      drawRect: mock(() => undefined),
      drawRRect: mock(() => undefined),
      restore: mock(() => undefined),
      save: mock(() => undefined),
      scale: mock(() => undefined),
      translate: mock(() => undefined)
    })),
    finishRecordingAsPicture: mock(() => picture),
    delete: mock(() => undefined)
  }

  return asRenderer({
    backdropFreeLayers: [],
    fontGeneration: 0,
    viewportImageRendering: false,
    renderingSceneBacking: false,
    worldViewport: { x: 0, y: 0, w: 0, h: 0 },
    renderNode: mock(() => undefined),
    fillPaint: {
      setShader: mock(() => undefined),
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setAlphaf: mock(() => undefined),
      setBlendMode: mock(() => undefined)
    },
    ck: {
      BlendMode: { SrcOver: 'source-over' },
      Color4f: mock((r, g, b, a) => ['color', r, g, b, a]),
      FilterMode: { Linear: 'linear' },
      LTRBRect: mock((left, top, right, bottom) => [left, top, right, bottom]),
      PictureRecorder: mock(() => recorder),
      TileMode: { Repeat: 'repeat' }
    },
    images: { supersampledOutput: null },
    makeRRect: mock(() => 'rrect')
  })
}

const node = { id: '1:2', source: { id: '' }, width: 100, height: 100 } as SceneNode

describe('schema fill fallback rendering', () => {
  test('renders pattern fills from referenced source nodes', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const source = graph.createNode('RECTANGLE', page.id, {
      width: 10,
      height: 10,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })
    source.source.id = '12:34'
    const renderer = createRenderer()
    const fill: Fill = {
      type: 'PATTERN',
      sourceNodeId: '12:34',
      patternSpacing: { x: 0.25, y: 0.4 },
      color: { r: 0.2, g: 0.3, b: 0.4, a: 0.8 },
      opacity: 1,
      visible: true
    }

    expect(applyFill(renderer, fill, node, graph)).toBe(true)
    expect(renderer.fillPaint.setShader).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'pattern-shader' })
    )
    expect(renderer.fillPaint.setColorComponents).not.toHaveBeenCalledWith(0.2, 0.3, 0.4, 0.8)
  })

  // A pattern with no source draws Figma's placeholder grid (`patterns/fill.test.ts`).
  test('renders NOISE fills as solid fallback', () => {
    const renderer = createRenderer()
    const fill: Fill = {
      type: 'NOISE',
      color: { r: 0.2, g: 0.3, b: 0.4, a: 0.8 },
      opacity: 1,
      visible: true
    }

    expect(applyFill(renderer, fill, node, new SceneGraph())).toBe(true)
    expect(renderer.fillPaint.setColorComponents).toHaveBeenCalledWith(0.2, 0.3, 0.4, 0.8)
  })
})
