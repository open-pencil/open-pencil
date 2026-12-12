import { expect, test } from 'bun:test'

import { encodeFigmaClipboard } from '@open-pencil/fig/clipboard'
import { encodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'

import { prepareClipboardImport } from '#core/clipboard/fig-import'
import { createEditor } from '#core/editor'

// Figma keeps an instance's override of a layer deleted from its component, and a paint bound
// to a variable the copy no longer carries. Opening a file skips and reports both; a paste of
// the same records reads them the same way instead of failing whole.
const records = [
  { guid: guid(1), type: 'DOCUMENT' },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
  {
    guid: guid(3),
    type: 'CANVAS',
    internalOnly: true,
    parentIndex: { guid: guid(1), position: '"' }
  },
  { guid: guid(4), type: 'SYMBOL', name: 'Button', parentIndex: { guid: guid(3), position: '!' } },
  {
    guid: guid(5),
    type: 'RECTANGLE',
    name: 'Background',
    size: { x: 40, y: 20 },
    parentIndex: { guid: guid(4), position: '!' }
  },
  {
    guid: guid(6),
    type: 'INSTANCE',
    name: 'Pasted button',
    parentIndex: { guid: guid(2), position: '!' },
    symbolData: {
      symbolID: guid(4),
      symbolOverrides: [{ guidPath: { guids: [guid(99)] }, visible: false }]
    },
    fillPaints: [
      {
        type: 'SOLID',
        color: { r: 1, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        colorVar: { value: { alias: { assetRef: { key: 'deleted-variable', version: '1' } } } }
      }
    ]
  }
] as NodeChange[]

test('a paste skips overrides of deleted layers and unresolved bindings, and reports them', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const operation = prepareClipboardImport(records, graph, page)
  operation.commit()

  const [root] = operation.plan.rootIds.map((id) => graph.getNode(id))
  expect(root?.name).toBe('Pasted button')
  expect(graph.getChildren(root?.id ?? '').map((node) => node.name)).toEqual(['Background'])
  expect(operation.diagnostics.map((entry) => entry.kind).toSorted()).toEqual([
    'binding',
    'property'
  ])
})

// A swap override can name a component the copy does not carry. Opening a file keeps that
// instance childless and reports the missing component.
const swapRecords = [
  ...records.slice(0, 3),
  { guid: guid(10), type: 'SYMBOL', name: 'Icon', parentIndex: { guid: guid(3), position: '!' } },
  {
    guid: guid(11),
    type: 'RECTANGLE',
    name: 'Glyph',
    size: { x: 16, y: 16 },
    parentIndex: { guid: guid(10), position: '!' }
  },
  { guid: guid(12), type: 'SYMBOL', name: 'Button', parentIndex: { guid: guid(3), position: '"' } },
  {
    guid: guid(13),
    type: 'INSTANCE',
    name: 'Icon slot',
    symbolData: { symbolID: guid(10) },
    parentIndex: { guid: guid(12), position: '!' }
  },
  {
    guid: guid(14),
    type: 'INSTANCE',
    name: 'Pasted button',
    parentIndex: { guid: guid(2), position: '!' },
    symbolData: {
      symbolID: guid(12),
      symbolOverrides: [{ guidPath: { guids: [guid(13)] }, overriddenSymbolID: guid(50) }]
    }
  }
] as NodeChange[]

test('a paste keeps an instance swapped to a missing component childless, and reports it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const operation = prepareClipboardImport(swapRecords, graph, page)
  operation.commit()

  const [root] = operation.plan.rootIds.map((id) => graph.getNode(id))
  const [slot] = graph.getChildren(root?.id ?? '')
  expect(slot.name).toBe('Icon slot')
  expect(slot.type).toBe('INSTANCE')
  expect(graph.getChildren(slot.id)).toEqual([])
  expect(operation.diagnostics).toEqual([
    { kind: 'component', diagnostic: { ownerId: '1:13', componentId: '1:50' } }
  ])
})

test('pasting Figma clipboard HTML returns the records it skipped', async () => {
  await initCodec()
  const editor = createEditor()
  try {
    const diagnostics = await editor.pasteFromHTML(encodeFigmaClipboard(records, [], 1))

    expect([...editor.graph.getAllNodes()].some((node) => node.name === 'Pasted button')).toBe(true)
    expect(diagnostics.map((entry) => entry.kind).toSorted()).toEqual(['binding', 'property'])
  } finally {
    editor.dispose()
  }
})

// A binding by id to a variable the copy does not carry, as Figma keeps one after the variable is
// deleted. Opening the file keeps it for saving; a paste into another document drops it.
const deletedRed = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  colorVar: { value: { alias: { guid: guid(99) } } }
}
const unheldRecords = [
  ...records.slice(0, 2),
  {
    guid: guid(20),
    type: 'RECTANGLE',
    name: 'Bound box',
    size: { x: 40, y: 20 },
    parentIndex: { guid: guid(2), position: '!' },
    fillPaints: [deletedRed]
  },
  {
    guid: guid(21),
    type: 'TEXT',
    name: 'Bound label',
    size: { x: 40, y: 20 },
    parentIndex: { guid: guid(2), position: '"' },
    textData: {
      characters: 'Hi',
      characterStyleIDs: [0, 1],
      styleOverrideTable: [{ styleID: 1, fillPaints: [deletedRed] }]
    }
  }
] as NodeChange[]

test('a paste drops bindings to variables the copy lacks, keeps their values, and reports them', () => {
  const graph = new SceneGraph()
  const operation = prepareClipboardImport(unheldRecords, graph, graph.getPages()[0].id)
  operation.commit()

  const [box, label] = operation.plan.rootIds.map((id) => graph.getNode(id))
  expect(box?.boundVariables).toEqual({})
  expect(box?.fills[0]?.color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  expect(label?.styleRuns.map((run) => run.style.boundVariables ?? {})).toEqual([{}])
  expect(operation.diagnostics).toEqual([
    {
      kind: 'binding',
      diagnostic: { sourceId: '1:20', field: 'fills/0/color', key: '1:99', path: [] }
    },
    {
      kind: 'binding',
      diagnostic: { sourceId: '1:21', field: 'fills/0/color', key: '1:99', path: [] }
    }
  ])
})

// A COLOR variable can carry an expression OpenPencil does not model that aliases a PAINT
// variable, a type it does not read. The reader keeps the COLOR variable and its reference to the
// PAINT id, and leaves the PAINT variable out. A paste must mark that reference unresolved, as the
// reader marks one it could not resolve, rather than fail the whole paste on a missing mapping.
const paintAliasRecords = [
  ...records.slice(0, 2),
  { guid: guid(30), type: 'VARIABLE_SET', variableSetModes: [{ id: guid(31), name: 'Default' }] },
  {
    guid: guid(32),
    type: 'VARIABLE',
    name: 'Brand paint',
    variableResolvedType: 'PAINT',
    variableSetID: { guid: guid(30) },
    variableDataValues: {
      entries: [{ modeID: guid(31), variableData: { dataType: 'ALIAS', value: {} } }]
    }
  },
  {
    guid: guid(33),
    type: 'VARIABLE',
    name: 'Brand color',
    variableResolvedType: 'COLOR',
    variableSetID: { guid: guid(30) },
    variableDataValues: {
      entries: [
        {
          modeID: guid(31),
          variableData: {
            dataType: 'EXPRESSION',
            resolvedDataType: 'COLOR',
            value: {
              expressionValue: {
                expressionFunction: 'PAINT_TO_COLOR',
                expressionArguments: [{ dataType: 'ALIAS', value: { alias: { guid: guid(32) } } }]
              }
            }
          }
        }
      ]
    }
  },
  {
    guid: guid(34),
    type: 'RECTANGLE',
    name: 'Brand box',
    size: { x: 40, y: 20 },
    parentIndex: { guid: guid(2), position: '!' },
    fillPaints: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 1, a: 1 },
        opacity: 1,
        visible: true,
        colorVar: { value: { alias: { guid: guid(33) } } }
      }
    ]
  }
] as NodeChange[]

test('a paste keeps a retained variable that aliases a skipped one, and does not fail whole', () => {
  const graph = new SceneGraph()
  const operation = prepareClipboardImport(paintAliasRecords, graph, graph.getPages()[0].id)
  operation.commit()

  const [box] = operation.plan.rootIds.map((id) => graph.getNode(id))
  expect(box?.name).toBe('Brand box')
  // The skipped PAINT variable is reported, so the dropped reference is not silent.
  expect(operation.diagnostics.map((entry) => entry.kind)).toContain('variable-type')
})

// A text that follows a path carries shaped glyphs and path data. Dropping a style run's binding
// to a missing variable must keep those: the resolved style does not change, so the text stays on
// its path rather than straightening.
function unitSquareBlob(): Uint8Array {
  const blob = new Uint8Array(1 + 4 * 9)
  const view = new DataView(blob.buffer)
  for (const [index, [cmd, x, y]] of (
    [
      [1, 0, 0],
      [2, 1, 0],
      [2, 1, 1],
      [2, 0, 1]
    ] as const
  ).entries()) {
    blob[index * 9] = cmd
    view.setFloat32(index * 9 + 1, x, true)
    view.setFloat32(index * 9 + 5, y, true)
  }
  return blob
}

const pathTextNetwork = encodeVectorNetworkBlob({
  vertices: [
    { x: 0, y: 0 },
    { x: 100, y: 0 }
  ],
  segments: [{ start: 0, end: 1, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: []
})
const pathTextRecords = [
  ...records.slice(0, 2),
  {
    guid: guid(40),
    type: 'TEXT_PATH',
    name: 'Along path',
    fontSize: 18,
    textData: {
      characters: 'AB',
      characterStyleIDs: [0, 1],
      styleOverrideTable: [{ styleID: 1, fillPaints: [deletedRed] }]
    },
    size: { x: 100, y: 100 },
    parentIndex: { guid: guid(2), position: '!' },
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 100, y: 100 } },
    textPathStart: { tValue: 0.5, forward: true },
    derivedTextData: {
      glyphs: [
        {
          position: { x: 50, y: 0 },
          fontSize: 18,
          firstCharacter: 0,
          advance: 0.6,
          commandsBlob: 1
        },
        {
          position: { x: 61, y: 0 },
          fontSize: 18,
          firstCharacter: 1,
          advance: 0.6,
          commandsBlob: 1
        }
      ]
    }
  }
] as NodeChange[]

test('a paste that drops a path text binding keeps the shaped glyphs and path', () => {
  const graph = new SceneGraph()
  const operation = prepareClipboardImport(pathTextRecords, graph, graph.getPages()[0].id, [
    pathTextNetwork,
    unitSquareBlob()
  ])
  operation.commit()

  const [text] = operation.plan.rootIds.map((id) => graph.getNode(id))
  expect(text?.type).toBe('TEXT')
  expect(text?.textPathData).not.toBeNull()
  expect(text?.derivedTextGlyphs?.length).toBeGreaterThan(0)
  // The run's binding to the missing variable is dropped, reported, and its value kept.
  const bound = text?.styleRuns.flatMap((run) => Object.keys(run.style.boundVariables ?? {}))
  expect(bound).toEqual([])
  expect(operation.diagnostics.map((entry) => entry.kind)).toContain('binding')
})
