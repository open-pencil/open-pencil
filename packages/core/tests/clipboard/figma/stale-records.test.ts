import { expect, test } from 'bun:test'

import { encodeArchive, open } from '#core-tests/helpers/fig/archive'

import { parseFigBuffer } from '@open-pencil/fig'
import { encodeFigmaClipboard, parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import { buildFigmaClipboardHTML } from '#core/clipboard'
import { prepareClipboardImport } from '#core/clipboard/fig-import'
import { createEditor } from '#core/editor'
import { exportFigFile } from '#core/io/formats/fig'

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

// Figma keeps a binding after its variable is deleted, and its copy carries the variable, marked
// soft-deleted, with its values. Its paste keeps the binding and the value, and so does ours.
const deletedVariableRecords = [
  ...records.slice(0, 3),
  {
    guid: guid(20),
    type: 'VARIABLE_SET',
    name: 'Colors',
    parentIndex: { guid: guid(3), position: '!' },
    variableSetModes: [{ id: guid(21), name: 'Mode 1', sortPosition: '!' }]
  },
  {
    guid: guid(22),
    type: 'VARIABLE',
    name: 'Red',
    parentIndex: { guid: guid(3), position: '"' },
    isSoftDeleted: true,
    variableSetID: { guid: guid(20) },
    variableResolvedType: 'COLOR',
    variableDataValues: {
      entries: [
        {
          modeID: guid(21),
          variableData: {
            value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } },
            dataType: 'COLOR',
            resolvedDataType: 'COLOR'
          }
        }
      ]
    }
  },
  {
    guid: guid(23),
    type: 'RECTANGLE',
    name: 'Bound box',
    size: { x: 40, y: 20 },
    parentIndex: { guid: guid(2), position: '!' },
    fillPaints: [
      {
        type: 'SOLID',
        color: { r: 1, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        colorVar: { value: { alias: { guid: guid(22) } }, dataType: 'ALIAS' }
      }
    ]
  }
] as NodeChange[]

test('a paste keeps a binding to a deleted variable the copy carries, as Figma does', () => {
  const graph = new SceneGraph()
  const operation = prepareClipboardImport(deletedVariableRecords, graph, graph.getPages()[0].id)
  operation.commit()

  const [box] = operation.plan.rootIds.map((id) => graph.getNode(id))
  const variable = graph.variables.get(box?.boundVariables['fills/0/color'] ?? '')
  expect(variable?.name).toBe('Red')
  expect(variable?.deleted).toBe(true)
  expect(box?.fills[0]?.color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
  expect(operation.diagnostics).toEqual([])
})

// A COLOR variable can carry an expression OpenPencil does not model that aliases a PAINT
// variable, a type it does not read. The reader keeps the COLOR variable and its reference to the
// PAINT id, and leaves the PAINT variable out. The transfer marks that reference unresolved, as the reader
// marks one it could not resolve, rather than fail the whole paste on a missing mapping.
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

// Opening a file keeps a binding to a variable the file lacks, so that saving writes it back. A
// copy of that layer in OpenPencil carries the binding without the variable; pasting it into
// another document lets the binding go and keeps the layer's value.
test('pasting an OpenPencil copy bound to a variable its file lacks keeps the value', async () => {
  await initCodec()
  const source = new SceneGraph()
  const box = source.createNode('RECTANGLE', source.getPages()[0].id, {
    name: 'Bound box',
    fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  const collection = source.createCollection('Library')
  const radius = source.createVariable('Radius', 'FLOAT', collection.id, 8)
  const tint = source.createVariable('Tint', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
  const editor = createEditor({ graph: source })
  try {
    editor.bindVariable(box.id, 'cornerRadius', radius.id)
    editor.bindVariable(box.id, 'fills/0/color', tint.id)
  } finally {
    editor.dispose()
  }
  const saved = parseFigBuffer((await exportFigFile(source)).slice().buffer)
  saved.nodeChanges = saved.nodeChanges.filter((record) => record.type !== 'VARIABLE')
  const opened = await open(encodeArchive(saved))
  const layer = expectDefined(
    [...opened.getAllNodes()].find((node) => node.name === 'Bound box'),
    'bound box'
  )
  expect(Object.keys(layer.boundVariables).toSorted()).toEqual(['cornerRadius', 'fills/0/color'])
  const clipboard = expectDefined(
    await parseFigmaClipboard(
      expectDefined(await buildFigmaClipboardHTML([layer], opened), 'html')
    ),
    'clipboard'
  )

  const target = new SceneGraph()
  const operation = prepareClipboardImport(
    clipboard.nodes,
    target,
    target.getPages()[0].id,
    clipboard.blobs
  )
  operation.commit()

  const [pasted] = operation.plan.rootIds.map((id) => target.getNode(id))
  expect(pasted?.boundVariables).toEqual({})
  expect(pasted?.cornerRadius).toBe(8)
  expect(pasted?.fills[0]?.color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
})
