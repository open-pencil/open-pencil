import { expect, test } from 'bun:test'

import { indexTemplateUses, slotWitness } from '#pixso/scene/slot-proof.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { guid, layer } from './fixture'

function proofLayer(id: number, kind: string, parent: number, fields?: RuntimeMessage): PixsoLayer {
  return {
    id: `0:${id}`,
    kind,
    parent: `0:${parent}`,
    position: '!',
    raw: layer(id, kind, parent, fields)
  }
}

const path = (...ids: number[]) => ({ guids: ids.map(guid) })

interface WitnessFixture {
  nested?: boolean
  cache?: RuntimeMessage[]
  edits?: RuntimeMessage[]
  mirrorFields?: RuntimeMessage
}

function witness({ nested, cache, edits = [], mirrorFields }: WitnessFixture = {}) {
  const root = proofLayer(2, 'SYMBOL', 1)
  const item = proofLayer(3, 'INSTANCE', 2)
  const definitions = { componentPropDef: [{ id: guid(7), type: 'INSTANCE_SWAP' }] }
  const slot = proofLayer(6, 'INSTANCE', nested ? 10 : 5, {
    componentPropRef: [{ defID: guid(7), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
  })
  const assignment = {
    componentPropAssignment: [
      {
        defID: guid(7),
        value: { guidValue: guid(2) },
        varValue: {
          dataType: 'SYMBOL_ID',
          resolvedDataType: 'SYMBOL_ID',
          value: { symbolIdValue: { guid: guid(2) }, ...mirrorFields }
        }
      }
    ]
  }
  const consumer = proofLayer(4, 'INSTANCE', 1, {
    ...(nested ? {} : assignment),
    symbolData: {
      symbolID: guid(5),
      symbolOverrides: nested ? [{ guidPath: path(9), ...assignment }, ...edits] : edits
    },
    derivedSymbolData: cache ?? [{ guidPath: nested ? path(9, 6, 3) : path(6, 3) }]
  })
  const rows = [
    proofLayer(1, 'CANVAS', 0),
    root,
    item,
    consumer,
    slot,
    proofLayer(5, 'SYMBOL', 1, nested ? {} : definitions),
    ...(nested
      ? [
          proofLayer(9, 'INSTANCE', 5, { symbolData: { symbolID: guid(10) } }),
          proofLayer(10, 'SYMBOL', 1, definitions)
        ]
      : [])
  ]
  const layers = new Map(rows.map((row) => [row.id, row]))
  const uses = indexTemplateUses(layers, new Set([item.id]))
  return slotWitness(layers, uses, root, item)
}

test('admits direct and nested swap assignments with the matching expanded cache', () => {
  expect(witness()).toEqual({ parent: '0:2', consumer: '0:4' })
  expect(witness({ nested: true, edits: [{ guidPath: path(5), name: 'Local name' }] })).toEqual({
    parent: '0:2',
    consumer: '0:4'
  })
})

test('rejects a mirror with extra payload or an edit along the nested slot route', () => {
  expect(witness({ mirrorFields: { floatValue: 1 } })).toBeUndefined()
  expect(
    witness({ nested: true, edits: [{ guidPath: path(5, 9, 6), name: 'Local name' }] })
  ).toBeUndefined()
})

test('requires a unique cache address for the item itself, not just for a descendant', () => {
  expect(witness({ cache: [{ guidPath: path(6, 3, 8) }] })).toBeUndefined()
  expect(witness({ cache: [{ guidPath: path(6, 3) }, { guidPath: path(6, 3) }] })).toBeUndefined()
})
