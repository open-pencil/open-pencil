import { mock } from 'bun:test'

import { asRenderer } from '#core-tests/canvas/helpers'

import type { InputRect, Paint } from '@open-pencil/canvaskit'
import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { createRendererImages } from '#core/canvas/images/state'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { RenderedBoundsCache } from '#core/canvas/renderer/visual-bounds'
import { renderEffects } from '#core/canvas/shadows/render'

/**
 * Reads the recorded calls off a stand-in method. The renderer stand-ins are widened to the real
 * CanvasKit and `SkiaRenderer` shapes, so their members are typed as the plain functions they
 * replace rather than as mocks, and the mock state has to be recovered at the read.
 */
export function mockCalls(fn: unknown): unknown[][] {
  const calls = (fn as { mock?: { calls?: unknown[][] } }).mock?.calls
  if (!calls) throw new Error('expected a mock function with recorded calls')
  return calls
}

/** A graph for effect tests whose nodes have no children to look up. */
export const TEST_GRAPH = new SceneGraph()

/** A complete node of `props.type` for effect tests, with every field the renderer reads. */
export function effectNode(props: Partial<SceneNode> & Pick<SceneNode, 'type'>): SceneNode {
  return createDefaultNode(() => props.id ?? 'node', props.type, props)
}

/** A fill to cast from: Figma casts no shadow from a shape with no fill, stroke, or child. */
export const OPAQUE_FILL: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 1, b: 1, a: 1 },
  opacity: 1,
  visible: true
}

export function createMockRenderer(overrides: Partial<SkiaRenderer> = {}): SkiaRenderer {
  class MockPath {
    delete = mock(() => undefined)
    setFillType = mock(() => undefined)
    copy = mock(() => new MockPath())
    makeCombined = mock(() => new MockPath())
    makeStroked = mock(() => new MockPath())
  }

  return asRenderer({
    images: createRendererImages(),
    ck: {
      Color4f: mock((r, g, b, a) => new Float32Array([r, g, b, a])),
      LTRBRect: mock((l, t, r, b) => new Float32Array([l, t, r, b])),
      RRectXY: mock(() => new Float32Array(12)),
      ClipOp: { Intersect: 0, Difference: 1 },
      Path: Object.assign(MockPath, {
        MakeFromOp: mock(() => new MockPath())
      }),
      PathBuilder: class {
        addOval = mock(() => this)
        addRect = mock(() => this)
        addRRect = mock(() => this)
        addPath = mock(() => this)
        transform = mock(() => this)
        delete = mock(() => undefined)
        moveTo = mock(() => this)
        lineTo = mock(() => this)
        cubicTo = mock(() => this)
        close = mock(() => this)
        detachAndDelete = mock(() => new MockPath())
      },
      PathOp: { Difference: 0, Union: 1 },
      FillType: { Winding: 0, EvenOdd: 1 },
      StrokeCap: { Butt: 0, Round: 1, Square: 2 },
      StrokeJoin: { Miter: 0, Round: 1, Bevel: 2 },
      Matrix: { translated: mock(() => new Float32Array(9)) },
      BlendMode: { SrcOver: 0, SrcIn: 1, DstOut: 2, Screen: 3, Multiply: 4 },
      PaintStyle: { Fill: 0, Stroke: 1 },
      ColorType: { RGBA_8888: 0 },
      AlphaType: { Premul: 0, Unpremul: 1 },
      ColorSpace: { SRGB: 0 },
      TileMode: { Decal: 0, Clamp: 1, Repeat: 2, Mirror: 3 },
      FilterMode: { Nearest: 0, Linear: 1 },
      MipmapMode: { None: 0, Nearest: 1, Linear: 2 },
      BLACK: new Float32Array([0, 0, 0, 1]),
      WHITE: new Float32Array([1, 1, 1, 1]),
      TRANSPARENT: new Float32Array([0, 0, 0, 0]),
      Paint: class {
        setBlendMode = mock(() => undefined)
        setImageFilter = mock(() => undefined)
        setAntiAlias = mock(() => undefined)
        setColor = mock(() => undefined)
        setColorComponents = mock(() => undefined)
        setShader = mock(() => undefined)
        setStyle = mock(() => undefined)
        delete = mock(() => undefined)
      },
      ColorFilter: {
        MakeBlend: mock(() => ({ delete: () => undefined })),
        MakeMatrix: mock(() => ({ delete: () => undefined }))
      }
    },
    documentColorSpace: 'srgb',
    renderColor: (color: Color) => color,
    auxFill: {
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setMaskFilter: mock(() => undefined),
      setImageFilter: mock(() => undefined),
      setAlphaf: mock(() => undefined),
      setBlendMode: mock(() => undefined),
      setShader: mock(() => undefined),
      delete: mock(() => undefined)
    },
    auxStroke: {
      setStrokeWidth: mock(() => undefined),
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setPathEffect: mock(() => undefined),
      setAlphaf: mock(() => undefined),
      setBlendMode: mock(() => undefined),
      delete: mock(() => undefined)
    },
    fillPaint: {
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setAlphaf: mock(() => undefined),
      setShader: mock(() => undefined),
      getColor: mock(() => new Float32Array([0, 0, 0, 1])),
      setBlendMode: mock(() => undefined),
      delete: mock(() => undefined)
    },
    strokePaint: {
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setShader: mock(() => undefined),
      setStrokeWidth: mock(() => undefined),
      setAlphaf: mock(() => undefined),
      setPathEffect: mock(() => undefined),
      setStrokeCap: mock(() => undefined),
      setStrokeJoin: mock(() => undefined),
      setStrokeMiter: mock(() => undefined),
      setBlendMode: mock(() => undefined),
      delete: mock(() => undefined)
    },
    opacityPaint: {
      setAlphaf: mock(() => undefined),
      setBlendMode: mock(() => undefined),
      delete: mock(() => undefined)
    },
    renderedBounds: new RenderedBoundsCache(),
    effectLayerPaint: {
      setColor: mock(() => undefined),
      setColorComponents: mock(() => undefined),
      setMaskFilter: mock(() => undefined),
      setImageFilter: mock(() => undefined),
      setColorFilter: mock(() => undefined),
      setBlendMode: mock(() => undefined),
      delete: mock(() => undefined)
    },
    color4f: mock((r, g, b, a) => new Float32Array([r, g, b, a])),
    ltrb: mock((l, t, r, b) => new Float32Array([l, t, r, b])),
    getCachedMaskBlur: mock(() => ({})),
    getCachedDropShadow: mock(() => ({})),
    getCachedShadowColoring: mock(() => ({})),
    getCachedDecalBlur: mock(() => ({})),
    getCachedBlur: mock(() => ({})),
    getCachedLayerBlur: mock(() => ({})),
    getStrokeGeometry: mock(() => null),
    getFillGeometry: mock(() => null),
    getVectorPaths: mock(() => null),
    makeRRect: mock(() => new Float32Array(12)),
    makeRRectWithSpread: mock(() => new Float32Array(12)),
    makePolygonPath: mock(function (this: SkiaRenderer) {
      return new this.ck.Path()
    }),
    renderText: mock(() => undefined),
    paintShapeContent: mock(() => undefined),
    applyClippedBlur: mock(() => undefined),
    clipNodeShape: mock(() => undefined),
    applyFill: mock(() => true),
    renderShape: mock(() => undefined),
    renderSection: mock(() => undefined),
    renderComponentSet: mock(() => undefined),
    renderEffects: mock((...args: Parameters<SkiaRenderer['renderEffects']>) =>
      renderEffects(asRenderer(overrides), ...args)
    ),
    drawNodeFill: mock(() => undefined),
    drawNodeStroke: mock(() => undefined),
    drawStrokeWithAlign: mock(() => undefined),
    nodePictures: {
      get: mock(() => undefined),
      set: mock(() => undefined),
      delete: mock(() => false)
    },
    isRectangularType: mock(() => true),
    drawCounts: { nodes: 0, culled: 0 },
    worldViewport: { x: 0, y: 0, w: 1000, h: 1000 },
    ...overrides
  })
}

export function createMockCanvas() {
  return {
    save: mock(() => undefined),
    restore: mock(() => undefined),
    restoreToCount: mock(() => undefined),
    translate: mock(() => undefined),
    concat: mock(() => undefined),
    rotate: mock(() => undefined),
    scale: mock(() => undefined),
    drawOval: mock(() => undefined),
    drawRRect: mock(() => undefined),
    drawCircle: mock(() => undefined),
    drawRect: mock(() => undefined),
    drawPath: mock(() => undefined),
    saveLayer: mock((_paint?: Paint, _bounds?: InputRect | null) => undefined),
    clipPath: mock(() => undefined),
    clipRRect: mock(() => undefined),
    clipRect: mock(() => undefined),
    drawPicture: mock(() => undefined),
    drawParagraph: mock(() => undefined)
  }
}
