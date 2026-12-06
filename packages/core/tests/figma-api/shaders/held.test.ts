import { beforeAll, describe, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange, type Paint } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { collectAllNodes } from '@open-pencil/test-support/fig/traversal'

import { FigmaAPI } from '#core/figma-api'

// Shapes and messages recorded on 2026-11-30 from Figma's own shaders in live Figma: a mesh
// gradient fill and a halftone effect. The keys here are made up.
const FILL = { key: 'f111', version: '7' }
const EFFECT = { key: 'e222', version: '9' }
const FILL_ID = 'f111/7'
const EFFECT_ID = 'e222/9'

const TESSELLATION = '10:1'
const CORNER = '10:2'
const CLIP = '20:1'
const CENTER = '20:2'

const RED = { r: 1, g: 0.25, b: 0.25, a: 1 }

const float = (value: number) => ({
  value: { floatValue: value },
  dataType: 'FLOAT',
  resolvedDataType: 'FLOAT'
})

function definition(
  localID: number,
  name: string,
  asset: { key: string; version: string },
  codeObjectType: string,
  componentPropDefs: object[]
): NodeChange {
  return {
    guid: guid(localID),
    type: 'CODE_COMPONENT',
    phase: 'CREATED',
    name,
    visible: false,
    locked: true,
    size: { x: 100, y: 100 },
    parentIndex: { guid: guid(2), position: `${localID}` },
    ...asset,
    codeObjectType,
    componentPropDefs
  } as NodeChange
}

const prop = (session: number, local: number, name: string, type: string, varValue: object) => ({
  id: { sessionID: session, localID: local },
  name,
  type,
  sortPosition: 'a',
  varValue
})

/** A Figma shader paint of the mesh gradient, setting `assignments`. */
function shaderPaint(componentPropAssignments: object[] = []): Paint {
  return {
    type: 'CUSTOM',
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL',
    customEffectId: { assetRef: FILL },
    componentPropAssignments
  }
}

function records(layer: Partial<NodeChange> = {}): NodeChange[] {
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
      ...layer
    },
    // Opening a file brings the definitions its layers' shaders name, as this one's do.
    {
      guid: guid(11),
      type: 'RECTANGLE',
      phase: 'CREATED',
      name: 'Holder',
      size: { x: 10, y: 10 },
      parentIndex: { guid: guid(1), position: '"' },
      fillPaints: [shaderPaint()],
      effects: [
        {
          type: 'CUSTOM',
          visible: true,
          blendMode: 'NORMAL',
          customEffectId: { assetRef: EFFECT }
        }
      ]
    },
    {
      guid: guid(2),
      type: 'CANVAS',
      phase: 'CREATED',
      name: 'Internal Only Canvas',
      internalOnly: true,
      parentIndex: { guid: guid(0), position: '~' }
    },
    definition(30, 'Mesh gradient', FILL, 'CUSTOM_FILL', [
      prop(10, 1, 'tessellation', 'NUMBER', float(128)),
      prop(10, 2, 'p00', 'COLOR_POINT', {
        value: {
          colorPointValue: {
            point: { x: 0, y: 0 },
            color: { value: { colorValue: RED }, dataType: 'COLOR', resolvedDataType: 'COLOR' }
          }
        },
        dataType: 'COLOR_POINT',
        resolvedDataType: 'COLOR_POINT'
      })
    ]),
    definition(31, 'Halftone', EFFECT, 'CUSTOM_EFFECT', [
      prop(20, 1, 'clipToAlpha', 'BOOL', {
        value: { boolValue: false },
        dataType: 'BOOLEAN',
        resolvedDataType: 'BOOLEAN'
      }),
      prop(20, 2, 'centerPos', 'VECTOR', {
        value: { vectorValue: { x: 50, y: 50 } },
        dataType: 'VECTOR',
        resolvedDataType: 'VECTOR'
      })
    ])
  ] as NodeChange[]
}

async function opened(layer: Partial<NodeChange> = {}) {
  const graph = await parseFigFile(archiveOfRecords(records(layer)), { populate: 'all' })
  const figma = new FigmaAPI(graph)
  const plate = expectDefined(
    collectAllNodes(graph).find((node) => node.name === 'Plate'),
    'plate'
  )
  const rectangle = expectDefined(figma.getNodeById(plate.id), 'plate proxy')
  return { graph, figma, rectangle }
}

/** Sets a value as a script does: untyped, checked at runtime. */
const assign = (target: object, field: string, value: unknown) => Reflect.set(target, field, value)
/** A field read as a script reads it, whatever the typings say it holds. */
const read = (target: object, field: string): unknown => Reflect.get(target, field)

async function savedPlate(graph: SceneGraph) {
  const saved = parseFigBuffer((await exportFigFile(graph)).slice().buffer as ArrayBuffer)
  return expectDefined(
    saved.nodeChanges.find((change) => change.name === 'Plate'),
    'saved plate'
  )
}

beforeAll(initCodec)

describe('Figma shaders the document holds', () => {
  test('are listed and imported by their key and version, each a fill or an effect', async () => {
    const { figma } = await opened()
    const shaders = await figma.listAvailableShaders()
    const mesh = expectDefined(shaders.find((shader) => shader.id === FILL_ID))
    expect(mesh).toMatchObject({ name: 'Mesh gradient', type: 'fill', imported: true })
    expect(mesh.propertyDefinitions?.[TESSELLATION]).toEqual({
      name: 'tessellation',
      type: 'NUMBER',
      defaultValue: 128
    })
    expect(mesh.propertyDefinitions?.[CORNER]).toEqual({
      name: 'p00',
      type: 'COLOR_POINT',
      defaultValue: { x: 0, y: 0, color: RED }
    })
    expect(shaders.find((shader) => shader.id === EFFECT_ID)?.type).toBe('effect')
    expect(await figma.importShaderById(EFFECT_ID)).toMatchObject({ id: EFFECT_ID })
  })

  test('a shader paint reads every property, the ones it sets over the defaults', async () => {
    const { rectangle } = await opened({
      fillPaints: [
        shaderPaint([
          { defID: { sessionID: 10, localID: 1 }, value: { floatValue: 0 }, varValue: float(32) }
        ])
      ]
    })
    expect(read(rectangle, 'fills')).toEqual([
      {
        type: 'SHADER',
        id: FILL_ID,
        properties: { [TESSELLATION]: 32, [CORNER]: { x: 0, y: 0, color: RED } },
        propertyMetadata: {
          [TESSELLATION]: { name: 'tessellation', type: 'NUMBER', defaultValue: 128 },
          [CORNER]: { name: 'p00', type: 'COLOR_POINT', defaultValue: { x: 0, y: 0, color: RED } }
        },
        visible: true,
        opacity: 1,
        blendMode: 'NORMAL'
      }
    ])
  })

  test('a written shader paint keeps the defaults it leaves out and saves as Figma writes it', async () => {
    const { graph, rectangle } = await opened()
    const corner = { x: 10, y: 20, color: { r: 0, g: 0, b: 1, a: 0.5 } }
    assign(rectangle, 'fills', [
      { type: 'SHADER', id: FILL_ID, properties: { [CORNER]: corner, [TESSELLATION]: 32 } }
    ])
    expect(read(rectangle, 'fills')).toEqual([
      expect.objectContaining({ properties: { [TESSELLATION]: 32, [CORNER]: corner } })
    ])
    const [saved] = expectDefined((await savedPlate(graph)).fillPaints, 'saved paints')
    expect(saved.type).toBe('CUSTOM')
    expect(saved.customEffectId).toEqual({ assetRef: FILL })
    // In the order of their ids, each with a placeholder of its kind, as Figma writes them.
    expect(saved.componentPropAssignments).toEqual([
      {
        defID: { sessionID: 10, localID: 1 },
        value: { floatValue: 0 },
        varValue: float(32)
      },
      {
        defID: { sessionID: 10, localID: 2 },
        value: {
          colorPointValue: {
            point: { x: 0, y: 0 },
            color: {
              value: { colorValue: { r: 0, g: 0, b: 0, a: 1 } },
              dataType: 'COLOR',
              resolvedDataType: 'COLOR'
            }
          }
        },
        varValue: {
          value: {
            colorPointValue: {
              point: { x: 10, y: 20 },
              color: {
                value: { colorValue: corner.color },
                dataType: 'COLOR',
                resolvedDataType: 'COLOR'
              }
            }
          },
          dataType: 'COLOR_POINT',
          resolvedDataType: 'COLOR_POINT'
        }
      }
    ])
  })

  test('takes a colour without alpha as opaque, and a point given a colour as its place', async () => {
    const { rectangle } = await opened()
    assign(rectangle, 'fills', [
      { type: 'SHADER', id: FILL_ID, properties: { [CORNER]: { x: 1, y: 2, color: RED } } }
    ])
    assign(rectangle, 'effects', [
      {
        type: 'SHADER',
        id: EFFECT_ID,
        visible: true,
        properties: { [CENTER]: { x: 1, y: 2, color: { r: 0, g: 0, b: 0 } } }
      }
    ])
    expect(read(rectangle, 'effects')).toEqual([
      expect.objectContaining({
        properties: expect.objectContaining({ [CENTER]: { x: 1, y: 2 } })
      })
    ])
  })

  test('a shader effect reads back with its properties and is saved as Figma writes it', async () => {
    const { graph, rectangle } = await opened()
    assign(rectangle, 'effects', [
      { type: 'SHADER', id: EFFECT_ID, visible: false, properties: { [CLIP]: true } }
    ])
    expect(read(rectangle, 'effects')).toMatchObject([
      {
        type: 'SHADER',
        id: EFFECT_ID,
        visible: false,
        properties: { [CLIP]: true, [CENTER]: { x: 50, y: 50 } }
      }
    ])
    const [saved] = expectDefined((await savedPlate(graph)).effects, 'saved effects')
    expect(saved).toMatchObject({
      type: 'CUSTOM',
      visible: false,
      customEffectId: { assetRef: EFFECT }
    })
  })

  test('a shader paint naming its key alone reads the id of the version the document holds', async () => {
    const { rectangle } = await opened({
      fillPaints: [{ ...shaderPaint(), customEffectId: { assetRef: { key: FILL.key } } }]
    })
    const [paint] = rectangle.fills as readonly object[]
    expect(read(paint, 'id')).toBe(FILL_ID)
    assign(rectangle, 'fills', [{ type: 'SHADER', id: FILL_ID }])
    expect(read((rectangle.fills as readonly object[])[0], 'id')).toBe(FILL_ID)
  })

  test('strokes take a shader paint', async () => {
    const { rectangle } = await opened()
    assign(rectangle, 'strokes', [{ type: 'SHADER', id: FILL_ID }])
    expect(read(rectangle, 'strokes')).toMatchObject([{ type: 'SHADER', id: FILL_ID }])
  })

  test('refuse shaders and properties the document does not hold, as Figma does', async () => {
    const { rectangle } = await opened()
    const cases: [field: string, value: unknown, message: string][] = [
      [
        'fills',
        [{ type: 'SHADER', id: 'f111' }],
        'in set_fills: Invalid shader id "f111". Expected an id from figma.listAvailableShaders().'
      ],
      [
        'fills',
        [{ type: 'SHADER', id: 'f111/1' }],
        'in set_fills: Invalid shader id "f111/1". Expected an id from figma.listAvailableShaders().'
      ],
      [
        'fills',
        [{ type: 'SHADER', id: EFFECT_ID }],
        `in set_fills: Invalid shader id "${EFFECT_ID}". Expected an id from figma.listAvailableShaders().`
      ],
      [
        'effects',
        [{ type: 'SHADER', id: FILL_ID, visible: true }],
        `in set_effects: Invalid shader id "${FILL_ID}". Expected an id from figma.listAvailableShaders().`
      ],
      [
        'fills',
        [{ type: 'SHADER', id: FILL_ID, properties: { tessellation: 5 } }],
        `in set_fills: Unknown CUSTOM fill property id "tessellation". Expected an id from the fill's propertyDefinitions.`
      ],
      [
        'effects',
        [{ type: 'SHADER', id: EFFECT_ID, visible: true, properties: { '1:2': 1 } }],
        `in set_effects: Unknown CUSTOM effect property id "1:2". Expected an id from the effect's propertyDefinitions.`
      ],
      [
        'fills',
        [{ type: 'SHADER', id: FILL_ID, properties: { [TESSELLATION]: 'x' } }],
        `in set_fills: Property "${TESSELLATION}" expects a number`
      ],
      [
        'fills',
        [{ type: 'SHADER', id: FILL_ID, properties: { [CORNER]: { x: 10, y: 10 } } }],
        `in set_fills: Property "${CORNER}" expects a color point { x, y, color }`
      ],
      [
        'effects',
        [{ type: 'SHADER', id: EFFECT_ID, visible: true, properties: { [CLIP]: 1 } }],
        `in set_effects: Property "${CLIP}" expects a boolean`
      ],
      [
        'effects',
        [{ type: 'SHADER', id: EFFECT_ID, visible: true, properties: { [CENTER]: 'x' } }],
        `in set_effects: Property "${CENTER}" expects a point { x, y }`
      ],
      [
        'effects',
        [{ type: 'SHADER', id: EFFECT_ID, visible: true, blendMode: 'NORMAL' }],
        'in set_effects: Property "effects" failed validation: Unrecognized key: "blendMode" at index 0'
      ]
    ]
    for (const [field, value, message] of cases)
      expect(() => assign(rectangle, field, value)).toThrow(message)
  })

  test('refuse a value no property can take, listing what each shape found', async () => {
    const { rectangle } = await opened()
    const at = `[0].properties.${TESSELLATION}`
    expect(() =>
      assign(rectangle, 'fills', [
        { type: 'SHADER', id: FILL_ID, properties: { [TESSELLATION]: Number.NaN } }
      ])
    ).toThrow(
      `in set_fills: Property "fills" failed validation: Expected ${at} to be one of the following, but none matched:\n` +
        `  Expected boolean, received NaN at ${at}\n` +
        `  Expected string, received NaN at ${at}\n` +
        `  Expected number, received NaN at ${at}\n` +
        `  Expected object, received NaN at ${at}`
    )
  })

  test('a text range reads its shader by its id alone', async () => {
    const { figma } = await opened()
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' })
    const text = figma.createText()
    text.characters = 'ab'
    text.setRangeFills(0, 1, [{ type: 'SHADER', id: FILL_ID }])
    expect(text.getRangeFills(0, 1)).toEqual([
      { type: 'SHADER', id: FILL_ID, visible: true, opacity: 1, blendMode: 'NORMAL' }
    ])
  })
})
