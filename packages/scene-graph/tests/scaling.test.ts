import { describe, expect, test } from 'bun:test'

import { pick } from 'es-toolkit/object'

import { SceneGraph, type Fill, type TextPathData } from '@open-pencil/scene-graph'
import { SHAPE_ADDRESS } from '@open-pencil/scene-graph/motion'
import { parseSVGPath } from '@open-pencil/scene-graph/parse-path'
import {
  scaleNodeChanges,
  scaledAtFloat32,
  scaledThroughFloat32
} from '@open-pencil/scene-graph/scaling'
import { percentLength, pixelLength, sharedParagraphSpacing } from '@open-pencil/scene-graph/text'

const pattern: Fill = {
  type: 'PATTERN',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  scale: 1,
  patternSpacing: { x: 4, y: 6 }
}

describe('scaling a vector', () => {
  test("scales a region's own paints as it scales the layer's", () => {
    const graph = new SceneGraph()
    const vector = graph.createNode('VECTOR', graph.getPages()[0].id, {
      width: 10,
      height: 10,
      fills: [pattern],
      vectorNetwork: {
        vertices: [{ x: 0, y: 0 }],
        segments: [],
        regions: [{ windingRule: 'NONZERO', loops: [], fills: [pattern] }]
      }
    })
    const changes = scaleNodeChanges(vector, 2, false)
    const [region] = changes.vectorNetwork?.regions ?? []
    expect(region?.fills).toEqual(changes.fills)
    expect(region?.fills?.[0]).toMatchObject({ scale: 2, patternSpacing: { x: 8, y: 12 } })
  })
})

test("scales a stroke's paint as it scales a fill, with its weight and dash", () => {
  const graph = new SceneGraph()
  const box = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    strokes: [{ ...pattern, weight: 3, align: 'INSIDE', dashPattern: [5, 2] }]
  })
  expect(scaleNodeChanges(box, 2, false).strokes?.[0]).toMatchObject({
    scale: 2,
    patternSpacing: { x: 8, y: 12 },
    weight: 6,
    dashPattern: [10, 4]
  })
})

describe('scaling text on a path', () => {
  const curve: TextPathData = {
    network: {
      vertices: [
        { x: 0, y: 100 },
        { x: 400, y: 100 }
      ],
      segments: [
        { start: 0, end: 1, tangentStart: { x: 100, y: -80 }, tangentEnd: { x: -100, y: -80 } }
      ],
      regions: []
    },
    normalizedSize: { x: 400, y: 160 },
    tValue: 0,
    forward: true
  }

  function pathText(graph: SceneGraph) {
    return graph.createNode('TEXT', graph.getPages()[0].id, {
      width: 400,
      height: 160,
      text: 'Lorem',
      fontSize: 32,
      textPathData: structuredClone(curve),
      textPathBox: { x: 10, y: 20, width: 400, height: 160 },
      derivedTextGlyphs: [
        {
          commandsBlob: new Uint8Array(4),
          x: 30,
          y: 90,
          fontSize: 32,
          rotation: -0.4,
          advance: 18
        },
        { commandsBlob: new Uint8Array(4), x: 50, y: 82, fontSize: 32, rotation: -0.3 }
      ]
    })
  }

  test('scales its glyphs and path box with the text and keeps the path', () => {
    const graph = new SceneGraph()
    const text = pathText(graph)

    graph.updateNode(text.id, scaleNodeChanges(text, 2, false))

    expect(text.textPathData).toEqual(curve)
    expect(text.textPathBox).toEqual({ x: 20, y: 40, width: 800, height: 320 })
    expect(text.derivedTextGlyphs).toMatchObject([
      { x: 60, y: 180, fontSize: 64, rotation: -0.4, advance: 36 },
      { x: 100, y: 164, fontSize: 64, rotation: -0.3 }
    ])
  })

  test.each([[[]], [null]])(
    'scales the path box and keeps the path of path text saved without glyphs %p',
    (derivedTextGlyphs) => {
      const graph = new SceneGraph()
      const text = graph.createNode('TEXT', graph.getPages()[0].id, {
        width: 400,
        height: 160,
        text: 'Lorem',
        fontSize: 32,
        textPathData: structuredClone(curve),
        textPathBox: { x: 10, y: 20, width: 400, height: 160 },
        derivedTextGlyphs
      })

      graph.updateNode(text.id, scaleNodeChanges(text, 2, false))

      expect(text.textPathData).toEqual(curve)
      expect(text.textPathBox).toEqual({ x: 20, y: 40, width: 800, height: 320 })
    }
  )

  test('leaves flat text to drop its glyphs and lay out again', () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      width: 400,
      height: 40,
      text: 'Lorem',
      fontSize: 32,
      derivedTextGlyphs: [{ commandsBlob: new Uint8Array(4), x: 0, y: 30, fontSize: 32 }]
    })

    expect(scaleNodeChanges(text, 2, false)).not.toHaveProperty('derivedTextGlyphs')
  })
})

describe('scaling a text', () => {
  test('scales how far its lines reach with them', () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      width: 100,
      height: 20,
      fontSize: 20,
      textAutoResize: 'NONE',
      derivedTextHeight: 60
    })
    expect(scaleNodeChanges(text, 2, false)).toMatchObject({ height: 40, derivedTextHeight: 120 })
  })

  test('leaves an auto-height text without a measured reach', () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      width: 100,
      height: 20,
      fontSize: 20,
      textAutoResize: 'HEIGHT'
    })
    expect(scaleNodeChanges(text, 2, false)).toMatchObject({ height: 40, derivedTextHeight: null })
  })
})

describe('scaling a text at float32', () => {
  test('gives a paragraph its own spacing as it gives the text its spacing', () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'One\nTwo',
      paragraphSpacing: 14,
      textParagraphs: [
        { listType: 'NONE', indentation: 0, paragraphSpacing: 14 },
        { listType: 'NONE', indentation: 0 }
      ]
    })
    graph.updateNode(text.id, scaleNodeChanges(text, 1.6, false))
    const scaled = graph.getNode(text.id)
    expect(scaled?.paragraphSpacing).toBe(Math.fround(14 * Math.fround(1.6)))
    expect(scaled && sharedParagraphSpacing(scaled, 'paragraphSpacing')).toBe(
      scaled?.paragraphSpacing ?? null
    )
  })

  test('gives a range its lengths as it gives the text its lengths', () => {
    const graph = new SceneGraph()
    const style = {
      fontSize: 12,
      lineHeight: pixelLength(14),
      letterSpacing: pixelLength(0.3)
    }
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'ab',
      ...style,
      styleRuns: [{ start: 0, length: 1, style }]
    })
    const changes = scaleNodeChanges(text, 1.6, false)
    expect(changes.styleRuns?.[0].style).toMatchObject(
      pick(changes, ['fontSize', 'lineHeight', 'letterSpacing'])
    )
  })

  test('leaves decoration lengths in percent to follow the scaled font size', () => {
    const graph = new SceneGraph()
    const lengths = {
      textDecorationThickness: percentLength(6.25),
      textUnderlineOffset: percentLength(25)
    }
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'abc',
      ...lengths,
      styleRuns: [{ start: 0, length: 1, style: lengths }]
    })
    const changes = scaleNodeChanges(text, 2, false)
    expect(changes).toMatchObject(lengths)
    expect(changes.styleRuns?.[0].style).toEqual(lengths)
  })

  test('leaves a range to follow the decoration lengths it does not set', () => {
    const graph = new SceneGraph()
    const text = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'abc',
      textDecorationThickness: pixelLength(2),
      textUnderlineOffset: pixelLength(3),
      styleRuns: [
        { start: 0, length: 1, style: { fontWeight: 700 } },
        // Null is Auto, set over the text's own length.
        {
          start: 1,
          length: 1,
          style: { textDecorationThickness: null, textUnderlineOffset: null }
        },
        {
          start: 2,
          length: 1,
          style: { textDecorationThickness: pixelLength(1), textUnderlineOffset: pixelLength(4) }
        }
      ]
    })
    const styles = scaleNodeChanges(text, 2, false).styleRuns?.map((run) => run.style)
    expect(styles).toStrictEqual([
      { fontWeight: 700 },
      { textDecorationThickness: null, textUnderlineOffset: null },
      { textDecorationThickness: pixelLength(2), textUnderlineOffset: pixelLength(8) }
    ])
  })
})

/**
 * A font size in an instance scaled `inner` inside one scaled `outer`, as read from Figma: the
 * value on creation and after the size changes, each through the inner instance alone and through
 * both. The scales are the `uniformScaleFactor`s Figma stored.
 */
const FIGMA_NESTED_SIZES = [
  [
    10, 13.3, 1.2000000476837158, 1.3000000715255737, 12, 15.960000991821289, 15.600000381469727,
    20.748003005981445
  ],
  [
    14.3, 9.7, 1.3700000047683716, 1.600000023841858, 19.590999603271484, 13.288999557495117,
    31.345600128173828, 21.262399673461914
  ],
  [
    11, 17.9, 0.8299999833106995, 1.899999976158142, 9.130000114440918, 14.856999397277832,
    17.347000122070313, 28.22829818725586
  ],
  [
    13.7, 12.1, 2.299999952316284, 0.699999988079071, 31.509998321533203, 27.829999923706055,
    22.05699920654297, 19.480998992919922
  ],
  [
    9.5, 10.5, 3.3299999237060547, 1.2100000381469727, 31.634998321533203, 34.96500015258789,
    38.278350830078125, 42.30765151977539
  ],
  [
    12, 15.1, 1.3700000047683716, 1, 16.440000534057617, 20.687000274658203, 16.440000534057617,
    20.687000274658203
  ],
  [
    10, 13.3, 1.3000000715255737, 1.2000000476837158, 13.000000953674316, 17.290000915527344,
    15.600001335144043, 20.748001098632813
  ],
  [
    7.3, 21.7, 1.7000000476837158, 1.100000023841858, 12.410000801086426, 36.8900032043457,
    13.6510009765625, 40.57900619506836
  ],
  [
    15.9, 8.3, 0.8999999761581421, 2.700000047683716, 14.309999465942383, 7.46999979019165,
    38.637001037597656, 20.16900062561035
  ],
  [
    10.1, 11.3, 1.899999976158142, 1.899999976158142, 19.190000534057617, 21.469999313354492,
    36.461002349853516, 40.792999267578125
  ],
  [
    6.7, 19.3, 2.8999998569488525, 1.4499999284744263, 19.42999839782715, 55.969993591308594,
    28.17349624633789, 81.15648651123047
  ],
  [
    18.3, 5.9, 1.149999976158142, 0.8500000238418579, 21.044998168945313, 6.784999847412109,
    17.888248443603516, 5.767250061035156
  ]
] as const

describe('scaling a length through nested instances', () => {
  test.each(FIGMA_NESTED_SIZES)(
    '%p then %p at %p inside %p gives what Figma shows',
    (size, next, inner, outer, oneLevel, oneLevelNext, twoLevels, twoLevelsNext) => {
      expect([scaledAtFloat32(size, inner), scaledAtFloat32(next, inner)]).toEqual([
        oneLevel,
        oneLevelNext
      ])
      expect([
        scaledThroughFloat32(size, [inner, outer]),
        scaledThroughFloat32(next, [inner, outer])
      ]).toEqual([twoLevels, twoLevelsNext])
    }
  )
})

test('a scaled vector scales the shapes it changes between with its path', () => {
  const graph = new SceneGraph()
  const triangle = parseSVGPath('M0 20 L10 0 L20 20 Z', 'NONZERO')
  const vector = graph.createNode('VECTOR', graph.getPages()[0].id, {
    width: 20,
    height: 20,
    vectorNetwork: triangle,
    keyframeTracks: {
      [SHAPE_ADDRESS]: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'PATH', value: triangle }, easing: { easing: 'LINEAR' } }
        ]
      }
    }
  })
  const changes = scaleNodeChanges(vector, 2, false)
  const shape = changes.keyframeTracks?.[SHAPE_ADDRESS]?.keyframes[0]?.value
  expect(shape?.type === 'PATH' && shape.value.vertices.map(({ x, y }) => [x, y])).toEqual([
    [0, 40],
    [20, 0],
    [40, 40]
  ])
})
