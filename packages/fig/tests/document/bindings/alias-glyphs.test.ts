import { expect, test } from 'bun:test'

import { applyDocumentValueBindings } from '#fig/document/bindings/values'
import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type DerivedTextGlyph, type SceneNode } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'

const size = { width: 40, height: 20 }
const empty = { characters: '' }

function labelGraph() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Copy')
  const label = graph.createVariable('Label', 'STRING', collection.id, 'AB')
  const parent = graph.createNode('INSTANCE', page, {
    componentPropertyAssignments: { title: '' },
    componentPropertyTextAliases: { title: { variableId: label.id, fallback: 'literal' } }
  })
  const glyphs: DerivedTextGlyph[] = [1, 2].map((id, i) => ({
    commandsBlob: new Uint8Array([0, id]),
    firstCharacter: i,
    fontSize: 16,
    x: i * 10,
    y: 15,
    advance: 10
  }))
  const text = { ...size, fontSize: 16, derivedLayout: size }
  const literal = graph.createNode('TEXT', page, {
    ...text,
    text: 'BA',
    derivedTextGlyphs: glyphs.map((g, i) => ({ ...g, commandsBlob: glyphs[1 - i].commandsBlob }))
  })
  const target = graph.createNode('TEXT', parent.id, {
    ...text,
    text: '',
    componentId: 'source',
    componentPropertyReferences: [{ field: 'TEXT', propertyId: 'title' }],
    boundVariables: { text: label.id },
    derivedTextGlyphs: glyphs
  })
  return { graph, page, label, parent, target, literal, glyphs }
}

test('reading a blank component fallback preserves only the placement’s own verified glyphs', () => {
  const { graph, label, target, literal, glyphs } = labelGraph()
  applyDocumentValueBindings(graph, [target, literal])
  expect(target.text).toBe('AB')
  expect(target.boundVariables.text).toBe(label.id)
  expect(target.derivedTextGlyphs).toBe(glyphs)
  expect(target.derivedLayout).toEqual(size)
  expect(literal.text).toBe('BA')
  graph.updateNode(target.id, { text: 'BA' })
  expect(target.derivedTextGlyphs).toBeNull()
  expect(target.derivedLayout).toBeNull()
})

const invalid: Record<string, (testCase: ReturnType<typeof labelGraph>) => void> = {
  'equal length but wrong text': ({ glyphs }) => {
    glyphs[1].commandsBlob = glyphs[0].commandsBlob
  },
  'ambiguous outline for B': ({ graph, page, literal, glyphs }) => {
    graph.createNode('TEXT', page, {
      ...size,
      text: 'B',
      fontSize: literal.fontSize,
      derivedLayout: size,
      derivedTextGlyphs: [{ ...glyphs[0] }]
    })
  },
  'different archive blob': ({ glyphs }) => {
    glyphs[1].commandsBlob = glyphs[1].commandsBlob.slice()
  },
  'nonempty fallback': ({ target }) => {
    target.text = 'AA'
  },
  'different alias': ({ parent }) => {
    parent.componentPropertyTextAliases.title = { variableId: 'other', fallback: 'literal' }
  },
  'direct binding without a property': ({ target }) => {
    target.componentPropertyReferences = []
  },
  'mismatched frame': ({ target }) => {
    target.width++
  },
  'stale advance': ({ glyphs }) => {
    glyphs[1].advance = 7
  },
  'wrong font': ({ literal }) => {
    literal.fontStyle = 'Medium'
  },
  'different features': ({ literal }) => {
    literal.fontFeatures = [{ tag: 'LIGA', enabled: true }]
  },
  'another bound label': ({ literal, label }) => {
    literal.boundVariables = { text: label.id }
  },
  'another instance child': ({ literal }) => {
    literal.componentId = 'other'
  },
  'a ligature': ({ glyphs }) => {
    glyphs[1].firstCharacter = 0
  },
  rotation: ({ glyphs }) => {
    glyphs[1].rotation = 1
  },
  'nonfinite placement': ({ glyphs }) => {
    glyphs[1].x = Number.NaN
  },
  'wrong glyph size': ({ glyphs }) => {
    glyphs[1].fontSize = 14
  },
  'scaled glyph': ({ glyphs }) => {
    glyphs[1].scaleX = 2
  },
  'missing glyph': ({ glyphs }) => {
    glyphs.pop()
  },
  'mixed face': ({ target }) => {
    target.styleRuns = [{ start: 0, length: 1, style: { fontSize: 14 } }]
  },
  'not a literal': ({ literal }) => {
    literal.componentPropertyReferences = [{ field: 'TEXT', propertyId: 'title' }]
  }
}
for (const [reason, alter] of Object.entries(invalid)) {
  test(`text still resolves but drops the cache: ${reason}`, () => {
    const sample = labelGraph()
    alter(sample)
    const { graph, target } = sample
    applyDocumentValueBindings(graph, [...graph.getAllNodes()])
    expect(target.text).toBe('AB')
    expect(target.derivedTextGlyphs).toBeNull()
    expect(target.derivedLayout).toBeNull()
  })
}

test('an earlier pass cannot vouch for a later placement', () => {
  const { graph, target, literal } = labelGraph()
  applyDocumentValueBindings(graph, [literal])
  applyDocumentValueBindings(graph, [target])
  expect(target.text).toBe('AB')
  expect(target.derivedTextGlyphs).toBeNull()
})

for (const nested of [false, true]) {
  test(`the reader keeps placement data while resolving ${nested ? 'nested' : 'direct'} text`, () => {
    const under = (id: number, position = '!') => ({ guid: guid(id), position })
    const defID = guid(20),
      mode = guid(21),
      variable = guid(22),
      set = guid(23)
    const layoutSize = { x: 40, y: 20 }
    const style = { fontSize: 16, size: layoutSize }
    const saved = (ids: number[]) => ({
      layoutSize,
      glyphs: ids.map((commandsBlob, i) => ({
        commandsBlob,
        position: { x: i * 10, y: 15 },
        firstCharacter: i,
        advance: 0.625,
        fontSize: 16
      }))
    })
    const componentPropAssignments = [
      {
        defID,
        value: { textValue: empty },
        varValue: {
          dataType: 'ALIAS',
          resolvedDataType: 'TEXT_DATA',
          value: { alias: { guid: variable } }
        }
      }
    ]
    const path = nested ? [guid(5), guid(3)] : [guid(3)]
    const records = [
      { guid: guid(1), type: 'CANVAS' },
      { guid: set, type: 'VARIABLE_SET', variableSetModes: [{ id: mode, name: 'Base' }] },
      {
        guid: variable,
        type: 'VARIABLE',
        variableResolvedType: 'STRING',
        variableSetID: { guid: set },
        variableDataValues: {
          entries: [
            { modeID: mode, variableData: { dataType: 'STRING', value: { textValue: 'AB' } } }
          ]
        }
      },
      {
        guid: guid(2),
        type: 'SYMBOL',
        parentIndex: under(1),
        componentPropDefs: [
          {
            id: defID,
            name: 'Title',
            type: 'TEXT',
            initialValue: { textValue: { characters: 'XX' } }
          }
        ]
      },
      {
        guid: guid(3),
        type: 'TEXT',
        parentIndex: under(2),
        ...style,
        textData: { characters: 'XX' },
        derivedTextData: saved([2, 2]),
        parameterConsumptionMap: {
          entries: [
            {
              variableField: 'TEXT_DATA',
              variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: defID } } }
            }
          ]
        }
      },
      { guid: guid(4), type: 'SYMBOL', parentIndex: under(1, '"') },
      { guid: guid(5), type: 'INSTANCE', parentIndex: under(4), symbolData: { symbolID: guid(2) } },
      {
        guid: guid(6),
        type: 'INSTANCE',
        name: 'Placed',
        parentIndex: under(1, '#'),
        derivedSymbolData: [
          { guidPath: { guids: path }, size: layoutSize, derivedTextData: saved([0, 1]) }
        ],
        symbolData: nested
          ? {
              symbolID: guid(4),
              symbolOverrides: [{ guidPath: { guids: [guid(5)] }, componentPropAssignments }]
            }
          : { symbolID: guid(2) },
        componentPropAssignments: nested ? undefined : componentPropAssignments
      },
      {
        guid: guid(7),
        type: 'TEXT',
        parentIndex: under(1, '$'),
        ...style,
        textData: { characters: 'BA' },
        derivedTextData: saved([1, 0])
      }
    ] as NodeChange[]
    const blobs = [1, 2, 3].map((n) => new Uint8Array([0, n]))
    const before = structuredClone({ records, blobs })
    const { graph } = materializeDocument(records, blobs, { derivedBounds: true })
    const child = (node: SceneNode) => graph.getChildren(node.id)[0]
    const placed = graph.getNode('1:6')
    if (!placed) throw new Error('Placed instance not found')
    const target = child(nested ? child(placed) : placed)
    expect(target.text).toBe('AB')
    expect(target.boundVariables.text).toBe('1:22')
    expect(target.derivedTextGlyphs?.map((g) => g.commandsBlob)).toEqual(blobs.slice(0, 2))
    expect({ records, blobs }).toEqual(before)
  })
}
