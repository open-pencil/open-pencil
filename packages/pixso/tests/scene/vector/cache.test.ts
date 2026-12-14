import { expect, test } from 'bun:test'

import { duplicateVectorCache } from '#pixso/scene/duplicate-vector-cache.ts'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { graphOf, layer } from '../fixture'

const g = (localID: number) => ({ sessionID: 0, localID })
const at = (localID: number) => ({ guids: [g(localID)] })
const size = { x: 20, y: 12 }
const transform = { m00: 1, m01: 0, m02: 3, m10: 0, m11: 1, m12: 4 }
function fixture() {
  const master: RuntimeMessage = {
    type: 'SYMBOL',
    guid: g(1),
    size,
    name: 'Vect',
    frameMaskDisabled: true,
    transform,
    visible: true
  }
  const rows: RuntimeMessage[] = [
    {
      type: 'VECTOR',
      guid: g(2),
      size,
      transform,
      strokeGeometry: [{ blobIndex: 0, windingRule: 'NONZERO' }],
      strokePaddingPath: [{ blobIndex: 1 }]
    }
  ]
  const cache: RuntimeMessage = {
    guidPath: at(2),
    size,
    transform,
    strokeGeometry: rows[0].strokeGeometry,
    strokePaddingPath: rows[0].strokePaddingPath,
    fillGeometry: []
  }
  const override: RuntimeMessage = {
    guidPath: at(1),
    autoLayoutAbsolutePos: true,
    stackChildPrimarySizing: 'FIXED'
  }
  const raw: RuntimeMessage = {
    ...master,
    type: 'INSTANCE',
    guid: g(4),
    visible: false,
    autoLayoutAbsolutePos: true,
    stackChildPrimarySizing: 'FIXED',
    symbolData: { symbolID: g(1), uniformScaleFactor: 1, symbolOverrides: [override] },
    derivedSymbolData: [cache, { guidPath: at(1), size }]
  }
  return { raw, master, rows, cache, override }
}
const check = ({ raw, master, rows }: ReturnType<typeof fixture>) =>
  duplicateVectorCache(raw, master, rows)
test('matches duplicate vector cache with an empty fill and a root size cache', () =>
  expect(check(fixture())).toBe(true))
test('only an explicitly enabled scope recovers a link from verified cache arrays', () => {
  const { raw, master, rows, cache } = fixture()
  const nodes = [
    layer(10, 'CANVAS', 0),
    layer(1, 'SYMBOL', 10, master),
    layer(2, 'VECTOR', 1, rows[0]),
    layer(4, 'INSTANCE', 10, raw)
  ]
  const bytes = encodePathCommandsBlob([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x: 3, y: 2 }
  ])
  const blobs = [{ bytes }, { bytes }]
  const baseline = graphOf(nodes, blobs)
  const placed = (result: typeof baseline) => {
    const node = result.graph.getNode(result.nodeIds.get('0:4') ?? '')
    if (!node) throw new Error('Missing placed vector fixture')
    return node
  }
  expect(placed(baseline).type).toBe('FRAME')
  const optIn = { recovery: { duplicateVectorCache: true } }
  const accepted = graphOf(nodes, blobs, optIn)
  const masterId = accepted.nodeIds.get('0:1')
  if (!masterId) throw new Error('Missing master vector fixture')
  expect(placed(accepted).componentId).toBe(masterId)
  expect(accepted.graph.getChildren(placed(accepted).id)[0].strokeGeometry[0].commandsBlob).toEqual(
    bytes
  )
  cache.strokePaddingPath = [{ blobIndex: 0 }]
  expect(placed(graphOf(nodes, blobs, optIn)).type).toBe('FRAME')
})

test('accepts a cache effect only when it exactly repeats a physical child effect', () => {
  const f = fixture()
  f.rows[0].effects = [{ type: 'DROP_SHADOW', radius: 2 }]
  f.cache.effects = f.rows[0].effects
  expect(check(f)).toBe(true)
  f.cache.effects = [{ type: 'DROP_SHADOW', radius: 3 }]
  expect(check(f)).toBe(false)
})
for (const [desc, change] of [
  [
    'new effect on the cache row',
    (f) => {
      f.cache.effects = []
    }
  ],
  [
    'foreign path',
    (f) => {
      f.cache.guidPath = at(8)
    }
  ],
  [
    'nested path',
    (f) => {
      f.cache.guidPath = { guids: [g(1), g(2)] }
    }
  ],
  [
    'different contour',
    (f) => {
      f.cache.strokePaddingPath = [{ commandsBlob: 2 }]
    }
  ],
  [
    'visible fill contour',
    (f) => {
      f.cache.fillGeometry = [{ commandsBlob: 2 }]
    }
  ],
  [
    'custom paint',
    (f) => {
      f.cache.fillPaints = []
    }
  ],
  [
    'size override',
    (f) => {
      f.raw.size = { x: 12, y: 12 }
    }
  ],
  [
    'authored child override',
    (f) => {
      f.override.guidPath = at(2)
    }
  ],
  [
    'different placement sizing',
    (f) => {
      f.override.stackChildPrimarySizing = 'RESIZE_TO_FIT'
    }
  ],
  [
    'missing cache',
    (f) => {
      f.raw.derivedSymbolData = []
    }
  ],
  [
    'duplicate cache',
    (f) => {
      f.raw.derivedSymbolData = [f.cache, f.cache]
    }
  ]
] satisfies [string, (f: ReturnType<typeof fixture>) => void][]) {
  test(`refuses ${desc}`, () => {
    const f = fixture()
    change(f)
    expect(check(f)).toBe(false)
  })
}
