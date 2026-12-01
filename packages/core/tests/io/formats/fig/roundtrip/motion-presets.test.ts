import { beforeAll, expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'
import { recordsOf } from '#core-tests/helpers/fig/patch'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { appliedMotionPresetIds } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

beforeAll(initCodec)

/** A keyframe record's number. */
const floatOf = (keyframe: NodeChange) =>
  (keyframe.keyframeValue as { value?: { floatValue?: number } } | undefined)?.value?.floatValue

interface TrackParameter {
  type: string
  value?: {
    animationPreset?: { animationPresetId?: { guid: GUID }; keyframeTrackId?: { guid: GUID } }
  }
}

/** The tracks a field's `KEYFRAME` expression names. */
function parametersOf(data: unknown): TrackParameter[] | undefined {
  const argument = (
    data as { value?: { expressionValue?: { expressionArguments?: { value?: unknown }[] } } }
  ).value?.expressionValue?.expressionArguments?.[1]
  return (argument?.value as { keyframeTrackParameterValue?: { parameters?: TrackParameter[] } })
    ?.keyframeTrackParameterValue?.parameters
}

const INTERNAL = guid(2, 20000001)
const ASSET = { key: 'motion-preset-position', version: '66:64' }

/** A layer sliding in by Figma's position preset, as Figma saves it (2026-12-01 capture). */
function records(): NodeChange[] {
  return [
    { guid: guid(0, 0), type: 'DOCUMENT', phase: 'CREATED', name: 'Document' },
    {
      guid: guid(1, 0),
      type: 'CANVAS',
      phase: 'CREATED',
      name: 'Page',
      parentIndex: { guid: guid(0, 0), position: '!' }
    },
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
      type: 'ROUNDED_RECTANGLE',
      phase: 'CREATED',
      name: 'Slides in',
      size: { x: 60, y: 60 },
      parentIndex: { guid: guid(1, 0), position: '!' },
      animationPresets: { presets: [{ animationPresetId: { guid: guid(21) }, sortPosition: '!' }] },
      // Figma binds the layer's move to the preset's saved track.
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'MOTION_TRANSLATION_X',
            variableData: {
              value: {
                expressionValue: {
                  expressionFunction: 'KEYFRAME',
                  expressionArguments: [
                    { value: { floatValue: 0 }, dataType: 'FLOAT', resolvedDataType: 'FLOAT' },
                    {
                      value: {
                        keyframeTrackParameterValue: {
                          parameters: [
                            {
                              type: 'ANIMATION_PRESET',
                              value: {
                                animationPreset: {
                                  animationPresetId: { guid: guid(21) },
                                  keyframeTrackId: { guid: guid(22) }
                                }
                              }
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
            }
          }
        ]
      }
    },
    {
      guid: guid(20),
      type: 'CODE_COMPONENT',
      phase: 'CREATED',
      name: 'motion.preset_name.position',
      key: ASSET.key,
      version: ASSET.version,
      codeObjectType: 'ANIMATION_PRESET',
      componentPropDefs: [
        {
          id: guid(34, 66),
          name: 'duration',
          type: 'NUMBER',
          varValue: { value: { floatValue: 0.5 }, dataType: 'FLOAT', resolvedDataType: 'FLOAT' }
        }
      ],
      parentIndex: { guid: INTERNAL, position: '!' }
    },
    {
      guid: guid(21),
      type: 'ANIMATION_PRESET_INSTANCE',
      phase: 'CREATED',
      name: 'motion.preset_name.position',
      backingCodeComponentId: { assetRef: ASSET },
      componentPropAssignments: [
        {
          defID: guid(34, 66),
          value: { floatValue: 0.6 },
          varValue: { value: { floatValue: 0.6 }, dataType: 'FLOAT', resolvedDataType: 'TIMING' }
        }
      ],
      timelineOffset: 200_000n,
      parentIndex: { guid: INTERNAL, position: '"' }
    }
  ] as NodeChange[]
}

async function opened(): Promise<SceneGraph> {
  const bytes = encodeArchive({
    nodeChanges: records(),
    thumbnailPNG: new Uint8Array(1),
    metaJSON: '{}'
  } as never)
  return parseFigFile(bytes.slice().buffer, { populate: 'all' })
}

/** Figma's hosted position preset, which a preset written from the scene graph names. */
const POSITION = { key: 'fe27a855e62104e12173fc35fd4e58aed5ad4bb7', version: '66:64' }

const id = (record: NodeChange) => `${record.guid?.sessionID}:${record.guid?.localID}`
const childrenOf = (records: NodeChange[], parent: NodeChange) =>
  records.filter(
    (record) =>
      record.parentIndex && id({ guid: record.parentIndex.guid } as NodeChange) === id(parent)
  )

/**
 * The saved layer's preset as Figma plays it: an instance with its start, backed by the position
 * preset's definition, and the keyframe tracks below it that move the layer in from the left.
 */
async function expectPresetKept(saved: Uint8Array) {
  const byGuid = recordsOf(saved)
  const records = [...byGuid.values()]
  const layer = expectDefined(records.find((record) => record.name === 'Slides in'))
  const [instanceId] = appliedMotionPresetIds(layer)
  const instance = expectDefined(byGuid.get(expectDefined(instanceId)))
  expect(instance).toMatchObject({
    type: 'ANIMATION_PRESET_INSTANCE',
    timelineOffset: 200_000n,
    backingCodeComponentId: { assetRef: POSITION }
  })
  expect(
    records.filter((record) => record.type === 'CODE_COMPONENT' && record.key === POSITION.key)
  ).toHaveLength(1)
  // x from 200 px left to its place over the preset's 0.6 s, then y held still.
  const tracks = childrenOf(records, instance).filter((record) => record.type === 'KEYFRAME_TRACK')
  const values = tracks.map((track) =>
    childrenOf(records, track).map((keyframe) => [
      Number(keyframe.timelinePosition ?? 0n) / 1e6,
      floatOf(keyframe)
    ])
  )
  expect(values).toEqual([
    [
      [0, -200],
      [0.6, 0]
    ],
    [
      [0, 0],
      [0.6, 0]
    ]
  ])
  // The layer binds its move to the written tracks only, not to the ones its file had.
  const bound = (layer.parameterConsumptionMap?.entries ?? []).map((entry) => [
    entry.variableField,
    parametersOf(entry.variableData)?.map((parameter) =>
      id({ guid: parameter.value?.animationPreset?.keyframeTrackId?.guid } as NodeChange)
    )
  ])
  expect(bound).toEqual([
    ['MOTION_TRANSLATION_X', [id(tracks[0])]],
    ['MOTION_TRANSLATION_Y', [id(tracks[1])]]
  ])
  // Each animates the layer's resting value itself, with no expression left from the file.
  for (const entry of layer.parameterConsumptionMap?.entries ?? [])
    expect(
      (
        entry.variableData as {
          value?: { expressionValue?: { expressionArguments?: { value?: unknown }[] } }
        }
      ).value?.expressionValue?.expressionArguments?.[0]?.value
    ).toEqual({ floatValue: 0 })
  // Opened again, the layer applies the same preset.
  const reopened = await parseFigFile(saved.slice().buffer, { populate: 'all' })
  const again = expectDefined([...reopened.getAllNodes()].find((node) => node.name === 'Slides in'))
  expect(again.motionPresets).toMatchObject([
    { kind: 'position', offset: 0.2, settings: { duration: 0.6 } }
  ])
}

test('a layer rewritten in its file keeps the motion preset it applies', async () => {
  const graph = await opened()
  const layer = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Slides in'))
  graph.updateNode(layer.id, { name: 'Slides in', x: 40 })
  await expectPresetKept(await exportFigFile(graph))
})

test('a whole save keeps the motion presets its layers apply', async () => {
  const graph = await opened()
  const page = graph.getPages()[0].id
  // A layer with keyframes takes a whole write.
  graph.createNode('RECTANGLE', page, {
    name: 'Animated',
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0 }, easing: easingPreset('LINEAR') },
          { time: 1, value: { type: 'FLOAT', value: 1 }, easing: easingPreset('LINEAR') }
        ]
      }
    }
  })
  await expectPresetKept(await exportFigFile(graph))
})
