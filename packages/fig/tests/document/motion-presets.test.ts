import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { materializeDocument, materializeFigArchive } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { MotionPreset } from '@open-pencil/scene-graph/motion'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const INTERNAL = guid(2, 20000001)
const ASSET = { key: 'motion-preset-position', version: '66:64' }
const text = (characters: string) => ({
  value: { textDataValue: { characters } },
  dataType: 'TEXT_DATA',
  resolvedDataType: 'TEXT_DATA'
})
const timing = (floatValue: number) => ({
  value: { floatValue },
  dataType: 'FLOAT',
  resolvedDataType: 'TIMING'
})

/** A layer sliding in from the top after 0.5 s by Figma's position preset (2026-12-01 capture). */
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
      size: { x: 40, y: 40 },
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
      parentIndex: { guid: INTERNAL, position: '!' },
      componentPropDefs: [
        { id: guid(25, 66), name: 'type', type: 'TEXT', varValue: text('slide_in') },
        { id: guid(26, 66), name: 'direction', type: 'TEXT', varValue: text('left') },
        {
          id: guid(27, 66),
          name: 'distance',
          type: 'NUMBER',
          varValue: { value: { floatValue: 200 }, dataType: 'FLOAT' }
        },
        { id: guid(33, 66), name: 'delay', type: 'NUMBER', varValue: timing(0) },
        { id: guid(34, 66), name: 'duration', type: 'NUMBER', varValue: timing(0.5) },
        {
          id: guid(35, 66),
          name: 'easing',
          type: 'EASING',
          varValue: { value: { easingValue: { easingType: 'OUT_CUBIC' } }, dataType: 'EASING' }
        }
      ]
    },
    {
      guid: guid(21),
      type: 'ANIMATION_PRESET_INSTANCE',
      phase: 'CREATED',
      name: 'motion.preset_name.position',
      backingCodeComponentId: { assetRef: ASSET },
      componentPropAssignments: [
        { defID: guid(26, 66), varValue: text('top') },
        { defID: guid(33, 66), varValue: timing(0.5) }
      ],
      timelineOffset: 500_000n,
      parentIndex: { guid: INTERNAL, position: '"' }
    }
  ] as NodeChange[]
}

test('a layer reads the preset it applies: its kind, settings over the defaults, and start', () => {
  const { graph } = materializeDocument(records())
  const layer = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Slides in'))
  expect(layer.motionPresets).toEqual([
    {
      id: '1:21',
      kind: 'position',
      settings: {
        type: 'slide_in',
        direction: 'top',
        distance: 200,
        delay: 0.5,
        duration: 0.5,
        easing: { easing: 'OUT_CUBIC' }
      },
      offset: 0.5
    }
  ])
  expect([...graph.getAllNodes()].some((node) => node.type === 'CODE_COMPONENT')).toBe(false)
})

const SLIDES_IN_FROM_TOP: MotionPreset = {
  id: '1:21',
  kind: 'position',
  settings: {
    type: 'slide_in',
    direction: 'top',
    distance: 200,
    delay: 0.5,
    duration: 0.5,
    easing: { easing: 'OUT_CUBIC' }
  },
  offset: 0.5
}

test('a file read from its archive finds the preset definition by the record’s header', async () => {
  const { graph } = materializeFigArchive(await figArchiveOf(records()))
  const layer = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Slides in'))
  expect(layer.motionPresets).toEqual([SLIDES_IN_FROM_TOP])
})

test('an instance plays the preset it applies', () => {
  const all = records()
  const layer = expectDefined(all.find((record) => record.name === 'Slides in'))
  const { animationPresets } = layer
  delete layer.animationPresets
  all.push(
    {
      guid: guid(30),
      type: 'SYMBOL',
      phase: 'CREATED',
      name: 'Card',
      size: { x: 40, y: 40 },
      parentIndex: { guid: guid(1, 0), position: '"' }
    },
    {
      guid: guid(31),
      type: 'INSTANCE',
      phase: 'CREATED',
      name: 'Card instance',
      size: { x: 40, y: 40 },
      symbolData: { symbolID: guid(30) },
      animationPresets,
      parentIndex: { guid: guid(1, 0), position: '#' }
    }
  )
  const { graph } = materializeDocument(all)
  const instance = expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === 'Card instance')
  )
  expect(instance.type).toBe('INSTANCE')
  expect(instance.motionPresets).toEqual([SLIDES_IN_FROM_TOP])
})
