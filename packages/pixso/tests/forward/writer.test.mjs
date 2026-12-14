import { expect, test } from 'bun:test'

import { compileTargetSchema } from '#pixso/forward/target-schema'

import { computeLayout } from '@open-pencil/core/layout'
import { readPixsoArchive } from '@open-pencil/pixso'
import { convertFigToPixso, decodeFigSource, writeFigProjection } from '@open-pencil/pixso/forward'

import { sourceCanvas } from './source.fixture.mjs'
import { schemaBytes } from './target.fixture.mjs'

const g = (localID) => ({ sessionID: 0, localID })
const layer = (i, type, fields = {}) => ({
  guid: g(i),
  type,
  phase: 'CREATED',
  ...(i ? { parentIndex: { guid: g(i === 1 ? 0 : 1), position: `!${i}` } } : {}),
  ...fields
})
const root = layer(0, 'DOCUMENT')
const canvas = layer(1, 'CANVAS')
const fixture = (...nodes) => ({
  nodeChanges: structuredClone([root, canvas, ...nodes]),
  blobs: [],
  images: [],
  thumbnailPNG: null
})

test('target selection rejects a ZIP header and a synthetic dictionary before reading FIG', async () => {
  for (const invalid of [new Uint8Array(), Uint8Array.of(0x50, 0x4b, 3, 4), schemaBytes]) {
    await expect(convertFigToPixso(null, invalid, { computeLayout })).rejects.toThrow(
      'schema-only bytes'
    )
  }
})

test('the byte decoder accepts a design canvas and rejects a board', async () => {
  const decoded = await decodeFigSource(sourceCanvas())
  expect(decoded.nodeChanges.map((node) => [node.type, node.name])).toEqual([
    ['DOCUMENT', undefined],
    ['CANVAS', 'Example']
  ])
  await expect(decodeFigSource(sourceCanvas('board'))).rejects.toThrow('Expected a FIG design')
})

test('schema-only preparation consumes every byte and takes ownership of a copy', () => {
  expect(() => compileTargetSchema(Uint8Array.of(...schemaBytes, 0))).toThrow('trailing bytes')
  const supplied = schemaBytes.slice()
  const target = compileTargetSchema(supplied)
  supplied.fill(0)
  expect(target.schemaBytes).toEqual(schemaBytes)
})

test('writer normalizes addresses, snapshots linked fills, and emits deterministic PIX bytes', async () => {
  const fillPaints = [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1 }]
  const ref = { guid: g(2) }
  const master = layer(3, 'SYMBOL', { fillPaints, styleIdForFill: ref, overrideKey: g(30) })
  const instance = layer(4, 'INSTANCE', {
    styleIdForFill: ref,
    symbolData: {
      symbolID: master.guid,
      symbolOverrides: [{ guidPath: { guids: [g(30)] }, fillPaints: [], styleIdForFill: ref }]
    }
  })
  const input = fixture(layer(2, 'RECTANGLE', { styleType: 'FILL', fillPaints }), master, instance)
  const before = structuredClone(input)
  const target = compileTargetSchema(schemaBytes)
  const result = await writeFigProjection(input, target, { computeLayout })
  const reopened = await readPixsoArchive(result.pix)
  expect(reopened.schemaBytes).toEqual(schemaBytes)
  expect(result.audit.paths.changed.override).toBe(1)
  expect(result.audit.paintSnapshots).toEqual(['0:4'])
  expect(reopened.message.pixsoNodes.at(-1)).toMatchObject({
    guid: g(4),
    inheritFillStyleID: g(2),
    fillPaints: [{ color: { r: 0, g: 255, b: 0, a: 255 } }],
    symbolData: {
      symbolOverrides: [
        {
          guidPath: { guids: [g(3)] },
          fillPaints: [],
          inheritFillStyleID: g(2)
        }
      ]
    }
  })
  expect((await writeFigProjection(input, target, { computeLayout })).pix).toEqual(result.pix)
  expect(input).toEqual(before)
})

test('writer preserves a literal default Slot as an editable swap with addressed cache geometry', async () => {
  const box = {
    size: { x: 100, y: 50 },
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  }
  const master = layer(2, 'SYMBOL', {
    ...box,
    componentPropDefs: [
      {
        id: g(30),
        type: 'SLOT',
        varValue: {
          dataType: 'SLOT_CONTENT_ID',
          value: {
            slotContentIdValue: { guid: { sessionID: 0xffffffff, localID: 0xffffffff } }
          }
        }
      }
    ]
  })
  const slot = layer(3, 'FRAME', {
    ...box,
    parentIndex: { guid: g(2), position: 'a' },
    componentPropRefs: [{ componentPropNodeField: 'SLOT_CONTENT_ID', defID: g(30) }]
  })
  const leaf = layer(4, 'RECTANGLE', { ...box, parentIndex: { guid: g(3), position: 'a' } })
  const placed = layer(5, 'INSTANCE', { ...box, symbolData: { symbolID: g(2) } })
  const input = fixture(master, slot, leaf, placed)
  const before = structuredClone(input)
  const { pix, audit } = await writeFigProjection(input, compileTargetSchema(schemaBytes), {
    computeLayout
  })
  const reopened = await readPixsoArchive(pix)
  const mapping = audit.slots.mappings.find((record) => record.kind === 'default')
  const rows = new Map(
    reopened.message.pixsoNodes.map((record) => [
      `${record.guid.sessionID}:${record.guid.localID}`,
      record
    ])
  )
  expect(rows.get('0:2').componentPropDef[0]).toMatchObject({
    type: 'INSTANCE_SWAP',
    initialValue: {
      guidValue: mapping.generatedComponentGuid
    }
  })
  expect(rows.get('0:3')).toMatchObject({
    type: 'INSTANCE',
    symbolData: { symbolID: mapping.generatedComponentGuid },
    componentPropRef: [{ componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID', defID: g(30) }]
  })
  expect(rows.get('0:4').parentIndex.guid).toEqual(mapping.generatedComponentGuid)
  expect(rows.get('0:5').derivedSymbolData).toContainEqual({
    ...box,
    guidPath: { guids: [g(3), g(4)] }
  })
  expect(audit.cache.changedValues).toBeGreaterThan(0)
  expect(input).toEqual(before)
})

test('unsupported Slot input fails before projecting unsupported fields, even in diagnostic mode', async () => {
  const input = fixture(
    layer(2, 'SYMBOL', {
      componentPropDefs: [
        {
          id: g(30),
          type: 'SLOT',
          varValue: { dataType: 'SLOT_CONTENT_ID', value: { expression: {} } }
        }
      ],
      unknownProjectionField: 1
    })
  )
  const before = structuredClone(input)
  const target = compileTargetSchema(schemaBytes)
  await expect(
    writeFigProjection(input, target, { diagnostic: true, computeLayout })
  ).rejects.toMatchObject({
    code: 'UNSUPPORTED_SLOT_CONTENT'
  })
  expect(input).toEqual(before)
})
