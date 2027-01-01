import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { pageRecords } from '@open-pencil/test-support/fig/page'

const INTERNAL = guid(2, 20000001)

/** A field animated by the track `trackId`, from `base`, as Figma writes it (2026-12-01 capture). */
function animated(base: VariableDataEntry, trackId: number): VariableDataEntry {
  return {
    value: {
      expressionValue: {
        expressionFunction: 'KEYFRAME',
        expressionArguments: [
          base,
          {
            value: {
              keyframeTrackParameterValue: {
                parameters: [
                  {
                    value: { manual: { keyframeTrackId: { guid: guid(trackId) } } },
                    type: 'MANUAL'
                  }
                ]
              }
            },
            dataType: 'KEYFRAME_TRACK_PARAMETER_DATA',
            resolvedDataType: 'KEYFRAME_TRACK_PARAMETER_DATA'
          }
        ]
      }
    },
    dataType: 'EXPRESSION',
    resolvedDataType: 'FLOAT'
  } as VariableDataEntry
}

const float = (floatValue: number) => ({
  value: { floatValue },
  dataType: 'FLOAT',
  resolvedDataType: 'FLOAT'
})

function track(localID: number, position: string, keyframes: NodeChange[]): NodeChange[] {
  return [
    {
      guid: guid(localID),
      type: 'KEYFRAME_TRACK',
      phase: 'CREATED',
      name: 'Keyframe Track',
      parentIndex: { guid: INTERNAL, position }
    },
    ...keyframes.map((keyframe, index) => ({
      ...keyframe,
      guid: guid(localID + index + 1),
      type: 'KEYFRAME',
      phase: 'CREATED' as const,
      name: 'Keyframe',
      parentIndex: { guid: guid(localID), position: String.fromCharCode(33 + index) }
    }))
  ]
}

/** A frame whose box moves, fades and changes colour, as Figma saves Motion (2026-12-01 capture). */
function records(): NodeChange[] {
  return [
    ...pageRecords({ sessionID: 0, name: 'Page', fields: { phase: 'CREATED' } }),
    {
      guid: INTERNAL,
      type: 'CANVAS',
      phase: 'CREATED',
      name: 'Internal Only Canvas',
      internalOnly: true,
      parentIndex: { guid: guid(0, 0), position: '"' }
    },
    {
      guid: guid(10),
      type: 'FRAME',
      phase: 'CREATED',
      name: 'Scene',
      size: { x: 400, y: 300 },
      parentIndex: { guid: guid(1, 0), position: '!' },
      timelineDuration: 3_000_000n,
      videoPlayback: { autoplay: false, mediaLoop: false, muted: true }
    },
    {
      guid: guid(11),
      type: 'ROUNDED_RECTANGLE',
      phase: 'CREATED',
      name: 'Box',
      size: { x: 80, y: 80 },
      opacity: 1,
      parentIndex: { guid: guid(10), position: '!' },
      fillPaints: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL',
          colorVar: animated(
            {
              value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } },
              dataType: 'COLOR',
              resolvedDataType: 'COLOR'
            },
            30
          )
        }
      ],
      parameterConsumptionMap: {
        entries: [
          { variableField: 'OPACITY', variableData: animated(float(100), 20) },
          { variableField: 'MOTION_TRANSLATION_X', variableData: animated(float(0), 40) }
        ]
      }
    },
    ...track(20, '!', [
      { keyframeValue: { value: { floatValue: 0 }, valueType: 'FLOAT' } },
      {
        timelinePosition: 800_000n,
        keyframeValue: { value: { floatValue: 100 }, valueType: 'FLOAT' },
        easingData: {
          easingType: 'CUSTOM_CUBIC',
          easingValue: { bezierEasing: { p1x: 0.2, p1y: 0, p2x: 0, p2y: 1 } }
        }
      }
    ]),
    ...track(30, '"', [
      { keyframeValue: { value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } }, valueType: 'COLOR' } },
      {
        timelinePosition: 1_000_000n,
        keyframeValue: { value: { colorValue: { r: 0, g: 0, b: 1, a: 1 } }, valueType: 'COLOR' }
      }
    ]),
    ...track(40, '#', [
      { keyframeValue: { value: { floatValue: 0 }, valueType: 'FLOAT' } },
      {
        timelinePosition: 500_000n,
        keyframeValue: { value: { floatValue: 120 }, valueType: 'FLOAT' },
        easingData: { easingType: 'HOLD' }
      }
    ])
  ] as NodeChange[]
}

test('a Motion file opens with its layers animated, and its keyframes are not layers', () => {
  const { graph } = materializeDocument(records())
  const box = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Box'))
  expect(Object.keys(box.keyframeTracks).toSorted()).toEqual([
    'fills/0/color',
    'motion/translationX',
    'opacity'
  ])
  expect(box.keyframeTracks.opacity).toEqual({
    operation: 'SET',
    keyframes: [
      {
        time: 0,
        value: { type: 'FLOAT', value: 0 },
        easing: { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } }
      },
      {
        time: 0.8,
        value: { type: 'FLOAT', value: 1 },
        easing: { easing: 'CUSTOM_CUBIC', bezier: { x1: 0.2, y1: 0, x2: 0, y2: 1 } }
      }
    ]
  })
  expect(box.keyframeTracks['motion/translationX'].keyframes[1]).toMatchObject({
    time: 0.5,
    easing: { easing: 'HOLD' }
  })
  expect(box.keyframeTracks['fills/0/color'].keyframes[1].value).toEqual({
    type: 'COLOR',
    value: { r: 0, g: 0, b: 1, a: 1 }
  })
  // The animated layer keeps its own values: full opacity, its red fill.
  expect(box.opacity).toBe(1)
  expect(box.fills[0].color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  expect(
    [...graph.getAllNodes()].some(
      (node) => node.name === 'Keyframe' || node.name === 'Keyframe Track'
    )
  ).toBe(false)
})

test('a frame keeps how its timeline plays', () => {
  const { graph } = materializeDocument(records())
  const scene = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Scene'))
  expect(scene.timeline).toEqual({ duration: 3, autoplay: false, loop: false, muted: true })
})

/** The value one keyframe of a track under `variableField` holds, for the number a file keeps. */
function readValue(variableField: string, stored: number) {
  const changes = records().map((record) =>
    record.name === 'Box'
      ? {
          ...record,
          parameterConsumptionMap: {
            entries: [{ variableField, variableData: animated(float(0), 20) }]
          }
        }
      : record
  ) as NodeChange[]
  const first = changes.find((record) => record.type === 'KEYFRAME')
  if (first) first.keyframeValue = { value: { floatValue: stored }, valueType: 'FLOAT' }
  const { graph } = materializeDocument(changes)
  const box = [...graph.getAllNodes()].find((node) => node.name === 'Box')
  return Object.values(expectDefined(box, 'box').keyframeTracks)[0]?.keyframes[0]?.value
}

test('a file keeps turns in radians, clockwise on the plane (2027-01-02 capture)', () => {
  const quarter = Math.fround(Math.PI / 2)
  expect(readValue('MOTION_ROTATION', -quarter)).toEqual({ type: 'FLOAT', value: 90 })
  for (const axis of ['X', 'Y', 'Z'])
    expect(readValue(`TRANSFORM_3D_ROTATION_${axis}`, quarter)).toEqual({
      type: 'FLOAT',
      value: 90
    })
  for (const field of ['TRANSFORM_3D_TRANSLATION_Z', 'SCENE_3D_PERSPECTIVE'])
    expect(readValue(field, 90)).toEqual({ type: 'FLOAT', value: 90 })
})
