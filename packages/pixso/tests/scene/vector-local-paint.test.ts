import { expect, test } from 'bun:test'

import { vectorPaintClaims } from '#pixso/scene/vector-local-paint.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
const g = (localID: number) => ({ sessionID: 1, localID })
const t = { m00: 1, m01: 0, m02: 7, m10: 0, m11: 1, m12: 0 },
  size = { x: 24, y: 24 }
const pigment = {
  type: 'SOLID',
  visible: true,
  opacity: 1,
  blendMode: 'NORMAL',
  color: { r: 1, g: 2, b: 3, a: 255 },
  colorVar: { dataType: 'ALIAS', resolvedDataType: 'COLOR', value: { alias: { guid: g(88) } } }
}
function fixture() {
  const master: RuntimeMessage = {
    type: 'SYMBOL',
    guid: g(1),
    size,
    transform: t,
    name: 'Node',
    frameMaskDisabled: false
  }
  const child: RuntimeMessage = {
    type: 'VECTOR',
    guid: g(2),
    size,
    transform: t,
    strokeGeometry: [{ blobIndex: 1 }]
  }
  const patch: RuntimeMessage = {
    guidPath: { guids: [g(2)] },
    strokePaints: [pigment],
    fillPaints: [],
    inheritFillStyleID: { sessionID: 0, localID: 0 }
  }
  const cache: RuntimeMessage = {
    guidPath: { guids: [g(2)] },
    size,
    strokeGeometry: child.strokeGeometry,
    transform: t
  }
  const raw: RuntimeMessage = {
    type: 'INSTANCE',
    guid: g(3),
    size,
    transform: t,
    name: 'Node',
    frameMaskDisabled: false,
    symbolData: { symbolID: g(1), uniformScaleFactor: 1, symbolOverrides: [patch] },
    derivedSymbolData: [cache]
  }
  return { raw, master, child, patch, cache }
}
const verify = ({ raw, master, child }: ReturnType<typeof fixture>) =>
  vectorPaintClaims(raw, master, [child])
test('removes no geometry while planning explicit paint and style clear', () =>
  expect(verify(fixture())?.children.get('1:2')).toEqual({ strokes: pigment, fills: null }))
for (const [description, change] of [
  [
    'foreign path',
    (f) => {
      f.patch.guidPath = { guids: [g(4)] }
    }
  ],
  [
    'non-neutral stroke thickness',
    (f) => {
      f.patch.strokeWeight = 2
    }
  ],
  [
    'an actual style link',
    (f) => {
      f.patch.inheritFillStyleID = g(11)
    }
  ],
  [
    'changed cached geometry',
    (f) => {
      f.cache.strokeGeometry = [{ blobIndex: 9 }]
    }
  ],
  [
    'a second paint',
    (f) => {
      f.patch.strokePaints = [pigment, pigment]
    }
  ],
  [
    'an unapplied style marker',
    (f) => {
      delete f.patch.fillPaints
    }
  ]
] satisfies [string, (f: ReturnType<typeof fixture>) => void][]) {
  test(`refuses ${description}`, () => {
    const f = fixture()
    change(f)
    expect(verify(f)).toBeUndefined()
  })
}
