import { afterAll, describe, expect, spyOn, test } from 'bun:test'

import { effect } from '#core-tests/canvas/blur/helpers'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type BlendMode, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { drawMaskedOverBackdrop } from '#core/canvas/blend/modes'
import { recordPicture } from '#core/canvas/renderer/picture'
import { renderPagesToPDF } from '#core/io/formats/pdf'

import {
  BOX,
  SIZE,
  createBlendCanvas,
  expectChannelsNear,
  expectNear,
  grey,
  greyBackdrop,
  nothing,
  premultiplied,
  solid,
  squareNetwork,
  stripes,
  type Scene
} from './helpers'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(SIZE, SIZE), 'surface'))
afterAll(() => renderer.destroy())

const { readPixels, renderPixel, renderCenter, renderMiddleRowRed } = createBlendCanvas(
  ck,
  renderer
)

const verticalGradient = (
  r: number,
  g: number,
  b: number,
  blendMode: BlendMode = 'NORMAL'
): Fill => ({
  type: 'GRADIENT_LINEAR',
  color: { r, g, b, a: 1 },
  opacity: 1,
  visible: true,
  blendMode,
  gradientStops: [
    { position: 0, color: { r, g, b, a: 1 } },
    { position: 1, color: { r, g, b, a: 0 } }
  ],
  gradientTransform: { m00: 0, m01: -1, m02: 1, m10: 1, m11: 0, m12: 0 }
})

const redBlueStripes = stripes(solid(0, 0, 1), solid(1, 0, 0))
const bwStripes = stripes(grey(0), grey(1))

const addMask = (graph: SceneGraph, parentId: string, props: Partial<SceneNode> = {}): SceneNode =>
  graph.createNode('RECTANGLE', parentId, {
    ...BOX,
    fills: [solid(0, 0, 0)],
    isMask: true,
    ...props
  })

const maskedRun = (
  mask: Partial<Pick<SceneNode, 'opacity' | 'maskType' | 'fills'>>,
  layers: Array<{ fill: Fill; blendMode?: BlendMode }>
): Scene => {
  return (graph, pageId) => {
    const group = graph.createNode('GROUP', pageId, { ...BOX, blendMode: 'PASS_THROUGH' })
    addMask(graph, group.id, {
      fills: mask.fills ?? [mask.maskType === 'LUMINANCE' ? solid(1, 1, 1) : solid(0, 0, 0)],
      opacity: mask.opacity ?? 1,
      maskType: mask.maskType ?? 'ALPHA'
    })
    for (const layer of layers) {
      graph.createNode('RECTANGLE', group.id, {
        ...BOX,
        fills: [layer.fill],
        blendMode: layer.blendMode ?? 'NORMAL'
      })
    }
  }
}

describe('blended layers under a mask blend with the backdrop', () => {
  test('black SCREEN fill under a gradient alpha mask leaves the backdrop unchanged (#2813)', () => {
    const maskedScreen = maskedRun({ fills: [verticalGradient(0, 0, 0)] }, [
      { fill: solid(0, 0, 0, 1, 'SCREEN') }
    ])
    for (const y of [4, SIZE / 2, SIZE - 4]) {
      for (const x of [2, 6]) {
        expectChannelsNear(
          renderPixel(x, y, maskedScreen, redBlueStripes),
          renderPixel(x, y, nothing, redBlueStripes)
        )
      }
    }
  })

  test('yellow MULTIPLY fill under a gradient alpha mask matches a gradient-opacity MULTIPLY fill (#2813)', () => {
    const maskedMultiply = maskedRun({ fills: [verticalGradient(0, 0, 0)] }, [
      { fill: solid(1, 1, 0, 1, 'MULTIPLY') }
    ])
    const directGradientMultiply: Scene = (graph, pageId) => {
      graph.createNode('RECTANGLE', pageId, {
        ...BOX,
        fills: [verticalGradient(1, 1, 0, 'MULTIPLY')]
      })
    }
    for (const y of [4, SIZE / 2, SIZE - 4]) {
      for (const x of [2, 6]) {
        expectChannelsNear(
          renderPixel(x, y, maskedMultiply, redBlueStripes),
          renderPixel(x, y, directGradientMultiply, redBlueStripes)
        )
      }
    }
  })

  test('matches Figma-measured grey values for multiply and screen layers under 50% and 70% masks', () => {
    const cases: Array<[number, number, BlendMode, number, number]> = [
      [0.5, 0.4, 'MULTIPLY', 0.5, 90],
      [0.5, 0.4, 'MULTIPLY', 0.7, 75],
      [0.5, 0.6, 'SCREEN', 0.5, 166],
      [0.5, 0.6, 'SCREEN', 0.7, 181],
      [0, 1, 'SCREEN', 0.5, 128],
      [1, 0, 'MULTIPLY', 0.5, 128]
    ]
    for (const [under, fill, blendMode, opacity, expected] of cases) {
      const scene = maskedRun({ opacity }, [{ fill: grey(fill), blendMode }])
      expectNear(renderCenter(scene, greyBackdrop(1, under))[0], expected)
    }
  })

  test('blends fill, stroke, vector region, soft light, and linear blend modes under a mask', () => {
    expectNear(
      renderCenter(maskedRun({ opacity: 0.5 }, [{ fill: grey(0.4, 1, 'MULTIPLY') }]))[0],
      90
    )

    const stroked: Scene = (graph, pageId) => {
      const group = graph.createNode('GROUP', pageId, BOX)
      addMask(graph, group.id, { opacity: 0.5 })
      graph.createNode('RECTANGLE', group.id, {
        ...BOX,
        fills: [],
        strokes: [{ ...grey(0.4, 1, 'MULTIPLY'), weight: SIZE * 2, align: 'CENTER' }],
        strokeWeight: SIZE * 2,
        strokeAlign: 'CENTER'
      })
    }
    expectNear(renderCenter(stroked)[0], 90)

    const vectorRegion: Scene = (graph, pageId) => {
      const group = graph.createNode('GROUP', pageId, BOX)
      addMask(graph, group.id, { opacity: 0.5 })
      graph.createNode('VECTOR', group.id, {
        ...BOX,
        fills: [grey(0.9)],
        vectorNetwork: squareNetwork([grey(0.4, 1, 'MULTIPLY')])
      })
    }
    expectNear(renderCenter(vectorRegion)[0], 90)

    for (const blendMode of ['SOFT_LIGHT', 'LINEAR_BURN', 'LINEAR_DODGE'] as const) {
      const backdropRed = renderCenter(nothing)[0]
      const opaque = renderCenter(maskedRun({ opacity: 1 }, [{ fill: grey(0.25), blendMode }]))[0]
      const half = renderCenter(maskedRun({ opacity: 0.5 }, [{ fill: grey(0.25), blendMode }]))[0]
      expectNear(half, (backdropRed + opaque) / 2)
    }
  })

  test('supports ALPHA, VECTOR, and LUMINANCE mask types with blending children', () => {
    const multiply = [{ fill: grey(0.4), blendMode: 'MULTIPLY' as const }]
    // VECTOR mask ignores fill opacity (0.5) and uses only mask opacity (1).
    expectNear(
      renderCenter(maskedRun({ maskType: 'VECTOR', fills: [solid(0, 0, 0, 0.5)] }, multiply))[0],
      renderCenter(maskedRun({ maskType: 'ALPHA', opacity: 1 }, multiply))[0]
    )
    // LUMINANCE mask applies mask opacity twice: 0.5 opacity -> 0.25 coverage.
    const backdrop = renderCenter(nothing)[0]
    const full = renderCenter(maskedRun({ opacity: 1 }, multiply))[0]
    expectNear(
      renderCenter(maskedRun({ maskType: 'LUMINANCE', opacity: 0.5 }, multiply))[0],
      backdrop + (full - backdrop) * 0.25
    )
  })

  test('combines consecutive masks and handles nested masks and translucent pass-through parents', () => {
    const consecutive: Scene = (graph, pageId) => {
      const group = graph.createNode('GROUP', pageId, BOX)
      for (const x of [0, SIZE / 2]) {
        graph.createNode('RECTANGLE', group.id, {
          x,
          width: SIZE / 2,
          height: SIZE,
          fills: [solid(0, 0, 0)],
          opacity: 0.5,
          isMask: true
        })
      }
      graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [grey(0.4)], blendMode: 'MULTIPLY' })
    }
    expectNear(renderPixel(10, SIZE / 2, consecutive)[0], 90)
    expectNear(renderPixel(30, SIZE / 2, consecutive)[0], 90)

    const backdrop = renderCenter(nothing)[0]
    const full = renderCenter(
      maskedRun({ opacity: 1 }, [{ fill: grey(0.4), blendMode: 'MULTIPLY' }])
    )[0]
    const quarter = backdrop + (full - backdrop) * 0.25

    const inTranslucentPassThrough: Scene = (graph, pageId) => {
      const outer = graph.createNode('FRAME', pageId, {
        ...BOX,
        fills: [],
        blendMode: 'PASS_THROUGH',
        opacity: 0.5
      })
      addMask(graph, outer.id, { opacity: 0.5 })
      graph.createNode('RECTANGLE', outer.id, { ...BOX, fills: [grey(0.4)], blendMode: 'MULTIPLY' })
    }
    expectNear(renderCenter(inTranslucentPassThrough)[0], quarter)

    const nestedMasks: Scene = (graph, pageId) => {
      const outer = graph.createNode('GROUP', pageId, BOX)
      addMask(graph, outer.id, { opacity: 0.5 })
      const inner = graph.createNode('GROUP', outer.id, BOX)
      addMask(graph, inner.id, { opacity: 0.5 })
      graph.createNode('RECTANGLE', inner.id, { ...BOX, fills: [grey(0.4)], blendMode: 'MULTIPLY' })
    }
    expectNear(renderCenter(nestedMasks)[0], quarter)
  })
})

describe('masked backdrop blending on translucent and bounded regions', () => {
  test('does not double-count a half-transparent backdrop where a masked sibling draws nothing', () => {
    const halfGrey = greyBackdrop(0.5)
    const sparseMask: Scene = (graph, pageId) => {
      const group = graph.createNode('GROUP', pageId, BOX)
      graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(0, 0, 0)], isMask: true })
      graph.createNode('RECTANGLE', group.id, {
        width: 4,
        height: 4,
        fills: [grey(0.4)],
        blendMode: 'MULTIPLY'
      })
    }
    expectChannelsNear(renderCenter(sparseMask, halfGrey), renderCenter(nothing, halfGrey))
  })

  test('interpolates premultiplied channels over a half-transparent backdrop', () => {
    const halfGrey = greyBackdrop(0.5)
    const multiply = [{ fill: grey(0.4), blendMode: 'MULTIPLY' as const }]
    const before = premultiplied(renderCenter(nothing, halfGrey))
    const opaque = premultiplied(renderCenter(maskedRun({ opacity: 1 }, multiply), halfGrey))
    const expected = before.map((channel, index) => (channel + opaque[index]) / 2)
    expectChannelsNear(
      premultiplied(renderCenter(maskedRun({ opacity: 0.5 }, multiply), halfGrey)),
      expected
    )
  })

  test('leaves pixels strictly outside the mask bounds untouched on a translucent backdrop', () => {
    const halfGrey = greyBackdrop(0.5)
    const insetMask: Scene = (graph, pageId) => {
      const group = graph.createNode('GROUP', pageId, BOX)
      graph.createNode('RECTANGLE', group.id, {
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        fills: [solid(0, 0, 0)],
        isMask: true
      })
      graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [grey(0.4)], blendMode: 'MULTIPLY' })
    }
    const expectedBackdrop = renderPixel(9, 20, nothing, halfGrey)
    expectChannelsNear(renderPixel(9, 20, insetMask, halfGrey), expectedBackdrop)
    expectChannelsNear(renderPixel(2, 2, insetMask, halfGrey), expectedBackdrop)
  })

  test('blurs the backdrop up to the mask edges for a masked BACKGROUND_BLUR layer', () => {
    const inset = 8
    const area = { x: inset, y: inset, width: SIZE - inset * 2, height: SIZE - inset * 2 }
    const maskedBlur =
      (opacity: number, blurred = true): Scene =>
      (graph, pageId) => {
        const group = graph.createNode('GROUP', pageId, BOX)
        graph.createNode('RECTANGLE', group.id, {
          ...area,
          fills: [solid(0, 0, 0)],
          opacity,
          isMask: true
        })
        graph.createNode('RECTANGLE', group.id, {
          ...area,
          fills: [grey(1, 0.01)],
          effects: blurred ? [effect('BACKGROUND_BLUR', 6)] : []
        })
      }
    const backdrop = renderMiddleRowRed(nothing, bwStripes)
    const opaque = renderMiddleRowRed(maskedBlur(1), bwStripes)
    const half = renderMiddleRowRed(maskedBlur(0.5), bwStripes)
    expect(opaque).not.toEqual(renderMiddleRowRed(maskedBlur(1, false), bwStripes))
    expect(half).not.toEqual(renderMiddleRowRed(maskedBlur(0.5, false), bwStripes))
    half.forEach((red, x) => expectNear(red, (opaque[x] + backdrop[x]) / 2))
  })

  test('blurs the backdrop for a translucent NORMAL layer with BACKGROUND_BLUR under a mask', () => {
    const maskedNormalBlur =
      (layerOpacity: number, blurred = true): Scene =>
      (graph, pageId) => {
        const group = graph.createNode('GROUP', pageId, BOX)
        addMask(graph, group.id, { opacity: 1 })
        graph.createNode('RECTANGLE', group.id, {
          ...BOX,
          blendMode: 'NORMAL',
          opacity: layerOpacity,
          fills: [grey(1, 0.01)],
          effects: blurred ? [effect('BACKGROUND_BLUR', 4)] : []
        })
      }
    const backdrop = renderMiddleRowRed(nothing, bwStripes)
    const opaque = renderMiddleRowRed(maskedNormalBlur(1), bwStripes)
    const half = renderMiddleRowRed(maskedNormalBlur(0.5), bwStripes)
    expect(opaque).not.toEqual(renderMiddleRowRed(maskedNormalBlur(1, false), bwStripes))
    expect(half).not.toEqual(renderMiddleRowRed(maskedNormalBlur(0.5, false), bwStripes))
    half.forEach((red, x) => expectNear(red, (opaque[x] + backdrop[x]) / 2))
  })

  test('keeps a translucent NORMAL group with BACKGROUND_BLUR from blending a MULTIPLY child with the backdrop under a mask', () => {
    const maskedNormalGroup =
      (blurred: boolean): Scene =>
      (graph, pageId) => {
        const maskGroup = graph.createNode('GROUP', pageId, BOX)
        addMask(graph, maskGroup.id, { opacity: 1 })
        const frame = graph.createNode('FRAME', maskGroup.id, {
          ...BOX,
          blendMode: 'NORMAL',
          opacity: 0.5,
          fills: [grey(1, 0.01)],
          effects: blurred ? [effect('BACKGROUND_BLUR', 4)] : []
        })
        graph.createNode('RECTANGLE', frame.id, {
          ...BOX,
          fills: [grey(0.4)],
          blendMode: 'MULTIPLY'
        })
      }
    // Isolated NORMAL group blends MULTIPLY (0.4) against its own layer instead of the 50% grey
    // backdrop (which would give ~90); at 50% opacity over 50% grey that yields 0.45 (~115).
    const blurred = renderCenter(maskedNormalGroup(true))
    const unblurred = renderCenter(maskedNormalGroup(false))
    expectNear(blurred[0], 115)
    expectChannelsNear(blurred, unblurred)
  })

  test('matches direct draw when recorded into an SkPicture and replayed', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    redBlueStripes(graph, page.id)
    maskedRun({ fills: [verticalGradient(0, 0, 0)] }, [{ fill: solid(1, 1, 0, 1, 'MULTIPLY') }])(
      graph,
      page.id
    )
    renderer.pageId = page.id
    const canvas = renderer.surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    renderer.renderSceneToCanvas(canvas, graph, page.id)
    const direct = readPixels(6, SIZE / 2, 1)

    const picture = recordPicture(renderer, ck.LTRBRect(0, 0, SIZE, SIZE), (rec) => {
      renderer.renderSceneToCanvas(rec, graph, page.id)
    })
    try {
      canvas.clear(ck.TRANSPARENT)
      canvas.drawPicture(picture)
      expectChannelsNear(readPixels(6, SIZE / 2, 1), direct)
    } finally {
      picture.delete()
    }
  })
})

describe('masked backdrop blending lifecycle, motion, and PDF fallback', () => {
  test('restores canvas saves and effectLayerPaint when drawing throws', () => {
    const canvas = renderer.surface.getCanvas()
    const saveCount = canvas.getSaveCount()
    expect(() =>
      drawMaskedOverBackdrop(
        renderer,
        canvas,
        ck.LTRBRect(0, 0, SIZE, SIZE),
        0,
        () => {
          canvas.save()
          throw new Error('masked draw failed')
        },
        () => undefined
      )
    ).toThrow('masked draw failed')
    expect(canvas.getSaveCount()).toBe(saveCount)
    expectNear(
      renderCenter(maskedRun({ opacity: 0.5 }, [{ fill: grey(0.4), blendMode: 'MULTIPLY' }]))[0],
      90
    )
  })

  test('skips runtime backdrop delta blenders on direct PDF pages and keeps them in pattern tiles', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, { ...BOX, fills: [solid(0, 0, 1)] })
    const group = graph.createNode('GROUP', frame.id, BOX)
    graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(0, 0, 0)], isMask: true })
    graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(1, 1, 0, 1, 'MULTIPLY')] })

    const setEffectBlender = spyOn(renderer.effectLayerPaint, 'setBlender')
    try {
      const pdf = renderPagesToPDF(renderer, graph, [{ pageId: page.id, nodeIds: [frame.id] }])
      expect(pdf?.data.length).toBeGreaterThan(0)
      expect(setEffectBlender).not.toHaveBeenCalled()
    } finally {
      setEffectBlender.mockRestore()
    }
    expect(renderer.drawingPDF).toBe(false)

    const source = graph.createNode('FRAME', page.id, { ...BOX, fills: [grey(0.5)] })
    const inner = graph.createNode('GROUP', source.id, {
      ...BOX,
      blendMode: 'PASS_THROUGH',
      opacity: 0.5
    })
    graph.createNode('RECTANGLE', inner.id, {
      ...BOX,
      blendMode: 'SCREEN',
      fills: [solid(0, 0, 0)]
    })
    const target = graph.createNode('RECTANGLE', page.id, {
      x: SIZE * 2,
      ...BOX,
      fills: [
        {
          type: 'PATTERN',
          color: { r: 1, g: 1, b: 1, a: 1 },
          opacity: 1,
          visible: true,
          sourceNodeId: source.id,
          scale: 1
        }
      ]
    })

    const setOpacityBlender = spyOn(renderer.opacityPaint, 'setBlender')
    try {
      const pdf = renderPagesToPDF(renderer, graph, [{ pageId: page.id, nodeIds: [target.id] }])
      expect(pdf?.data.length).toBeGreaterThan(0)
      expect(setOpacityBlender).toHaveBeenCalled()
    } finally {
      setOpacityBlender.mockRestore()
    }
  })

  test('preserves internal blending inside a luminance mask group under a translucent pass-through parent', () => {
    const renderLumaMask = (outerOpacity: number): number =>
      renderCenter((graph, pageId) => {
        const outer = graph.createNode('GROUP', pageId, {
          ...BOX,
          blendMode: 'PASS_THROUGH',
          opacity: outerOpacity
        })
        const maskGroup = graph.createNode('GROUP', outer.id, {
          ...BOX,
          isMask: true,
          maskType: 'LUMINANCE'
        })
        graph.createNode('RECTANGLE', maskGroup.id, { ...BOX, fills: [grey(0.5)] })
        const inner = graph.createNode('GROUP', maskGroup.id, {
          ...BOX,
          blendMode: 'PASS_THROUGH',
          opacity: 0.5
        })
        graph.createNode('RECTANGLE', inner.id, {
          ...BOX,
          blendMode: 'MULTIPLY',
          fills: [grey(0.4)]
        })
        graph.createNode('RECTANGLE', outer.id, { ...BOX, fills: [solid(1, 0, 0)] })
      }, nothing)[3]

    expectNear(renderLumaMask(1), 90)
    expectNear(renderLumaMask(0.99), 89)
  })

  test('uses animated opacity from motion overlays when choosing the masked backdrop blend path', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    greyBackdrop()(graph, page.id)
    const group = graph.createNode('GROUP', page.id, BOX)
    graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(0, 0, 0)], isMask: true })
    const animated = graph.createNode('RECTANGLE', group.id, {
      ...BOX,
      opacity: 0.5,
      blendMode: 'NORMAL',
      fills: [solid(0, 0, 0, 1, 'SCREEN')]
    })
    renderer.pageId = page.id
    const canvas = renderer.surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    renderer.renderSceneToCanvas(canvas, graph, page.id, {
      motion: new Map([
        [
          animated.id,
          { fields: { opacity: 1 }, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 } }
        ]
      ])
    })
    expectChannelsNear(readPixels(SIZE / 2, SIZE / 2, 1), [128, 128, 128, 255])
  })

  test('isolates pattern tile backdrop blending from a translucent pass-through target', () => {
    const pixel = renderCenter((graph, pageId) => {
      const source = graph.createNode('FRAME', pageId, { x: -SIZE * 2, ...BOX, fills: [grey(0.5)] })
      const group = graph.createNode('GROUP', source.id, BOX)
      graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(0, 0, 0)], isMask: true })
      graph.createNode('RECTANGLE', group.id, { ...BOX, fills: [solid(0, 0, 0, 1, 'SCREEN')] })
      const patternFill: Fill = {
        type: 'PATTERN',
        color: { r: 1, g: 1, b: 1, a: 1 },
        opacity: 1,
        visible: true,
        sourceNodeId: source.id,
        scale: 1
      }
      graph.createNode('RECTANGLE', pageId, { ...BOX, opacity: 0.5, fills: [patternFill] })
      graph.createNode('RECTANGLE', pageId, { ...BOX, fills: [patternFill] })
    }, nothing)
    expectChannelsNear(pixel, [128, 128, 128, 255])
  })
})
