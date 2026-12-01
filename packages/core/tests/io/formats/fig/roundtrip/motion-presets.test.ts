import { beforeAll, expect, test } from 'bun:test'

import { encodeArchive } from '#core-tests/helpers/fig/archive'
import { recordsOf } from '#core-tests/helpers/fig/patch'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { appliedMotionPresetIds } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

beforeAll(initCodec)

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
      animationPresets: { presets: [{ animationPresetId: { guid: guid(21) }, sortPosition: '!' }] }
    },
    {
      guid: guid(20),
      type: 'CODE_COMPONENT',
      phase: 'CREATED',
      name: 'motion.preset_name.position',
      key: ASSET.key,
      version: ASSET.version,
      codeObjectType: 'ANIMATION_PRESET',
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

function expectPresetKept(saved: Uint8Array) {
  const byGuid = recordsOf(saved)
  const layer = expectDefined([...byGuid.values()].find((record) => record.name === 'Slides in'))
  const [instanceId] = appliedMotionPresetIds(layer)
  const instance = expectDefined(byGuid.get(expectDefined(instanceId)))
  expect(instance).toMatchObject({
    type: 'ANIMATION_PRESET_INSTANCE',
    timelineOffset: 200_000n,
    backingCodeComponentId: { assetRef: ASSET }
  })
  // The instance's definition is saved beside it, the one its asset reference names.
  expect(
    [...byGuid.values()].filter(
      (record) =>
        record.type === 'CODE_COMPONENT' &&
        record.key === ASSET.key &&
        record.version === ASSET.version &&
        record.codeObjectType === 'ANIMATION_PRESET'
    )
  ).toHaveLength(1)
}

test('a layer rewritten in its file keeps the motion preset it applies', async () => {
  const graph = await opened()
  const layer = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Slides in'))
  graph.updateNode(layer.id, { name: 'Slides in', x: 40 })
  expectPresetKept(await exportFigFile(graph))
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
  expectPresetKept(await exportFigFile(graph))
})
