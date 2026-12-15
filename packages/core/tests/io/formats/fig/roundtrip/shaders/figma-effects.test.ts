import { beforeAll, describe, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type Effect as KiwiEffect, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { BLACK } from '@open-pencil/scene-graph/constants'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import {
  SHADER_ASSET,
  shaderDefinitionRecords
} from '@open-pencil/test-support/fig/shader-definition'
import { collectAllNodes } from '@open-pencil/test-support/fig/traversal'

const ASSIGNMENTS = [
  {
    defID: { sessionID: 7, localID: 8 },
    varValue: { value: { floatValue: 0.25 }, dataType: 'FLOAT', resolvedDataType: 'FLOAT' }
  }
]

/** A Figma shader effect as Figma writes it, with the shadow fields it fills in. */
const FIGMA_SHADER: KiwiEffect = {
  type: 'CUSTOM',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  visible: true,
  blendMode: 'NORMAL',
  showShadowBehindNode: false,
  customEffectId: { assetRef: SHADER_ASSET },
  componentPropAssignments: ASSIGNMENTS
}

const BLUR: KiwiEffect = {
  type: 'FOREGROUND_BLUR',
  radius: 6,
  visible: true,
  blendMode: 'NORMAL'
}

function records(effects: KiwiEffect[]): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT', phase: 'CREATED', name: 'Document' },
    {
      guid: guid(1),
      type: 'CANVAS',
      phase: 'CREATED',
      name: 'Page',
      parentIndex: { guid: guid(0), position: '!' }
    },
    {
      guid: guid(10),
      type: 'RECTANGLE',
      phase: 'CREATED',
      name: 'Plate',
      size: { x: 40, y: 20 },
      parentIndex: { guid: guid(1), position: '!' },
      effects
    },
    ...shaderDefinitionRecords(guid(0), guid(2), guid(20))
  ] as NodeChange[]
}

async function opened(effects: KiwiEffect[]) {
  const graph = await parseFigFile(archiveOfRecords(records(effects)), { populate: 'all' })
  const plate = expectDefined(
    collectAllNodes(graph).find((node) => node.name === 'Plate'),
    'plate'
  )
  return { graph, plate }
}

async function savedEffects(graph: Awaited<ReturnType<typeof opened>>['graph']) {
  const saved = parseFigBuffer((await exportFigFile(graph)).slice().buffer as ArrayBuffer)
  const plate = expectDefined(
    saved.nodeChanges.find((change) => change.name === 'Plate'),
    'saved plate'
  )
  return plate.effects ?? []
}

beforeAll(initCodec)

describe('Figma shader effects through a .fig archive', () => {
  test('a shader effect opens as a Shader effect naming its shader and its values', async () => {
    const { plate } = await opened([FIGMA_SHADER])
    expect(plate.effects).toHaveLength(1)
    const [effect] = plate.effects
    expect(effect.type).toBe('SHADER')
    expect(effect.shader).toBeUndefined()
    expect(effect.customEffectAssetRef).toEqual(SHADER_ASSET)
    expect(effect.componentPropAssignments).toEqual(ASSIGNMENTS)
  })

  test('a shader effect is saved back as Figma wrote it', async () => {
    const { graph } = await opened([FIGMA_SHADER, BLUR])
    const [shader] = await savedEffects(graph)
    expect(shader.type).toBe('CUSTOM')
    expect(shader.customEffectId).toEqual(FIGMA_SHADER.customEffectId)
    expect(shader.componentPropAssignments).toEqual(ASSIGNMENTS)
  })

  test('a shader effect survives an edit of the layer’s other effects', async () => {
    const { graph, plate } = await opened([FIGMA_SHADER, BLUR])
    graph.updateNode(plate.id, {
      effects: [
        ...plate.effects,
        {
          type: 'DROP_SHADOW',
          color: { ...BLACK, a: 0.5 },
          offset: { x: 0, y: 2 },
          radius: 3,
          spread: 0,
          visible: true
        }
      ]
    })
    const saved = await savedEffects(graph)
    expect(saved.map((effect) => effect.type)).toEqual(['CUSTOM', 'FOREGROUND_BLUR', 'DROP_SHADOW'])
    expect(saved[0].customEffectId).toEqual(FIGMA_SHADER.customEffectId)
    expect(saved[0].componentPropAssignments).toEqual(ASSIGNMENTS)
  })

  test('a hidden shader effect stays hidden', async () => {
    const { graph, plate } = await opened([FIGMA_SHADER, BLUR])
    graph.updateNode(plate.id, {
      effects: plate.effects.map((effect) => ({ ...effect, visible: false }))
    })
    const [shader] = await savedEffects(graph)
    expect(shader.visible).toBe(false)
    expect(shader.customEffectId).toEqual(FIGMA_SHADER.customEffectId)
  })
})
