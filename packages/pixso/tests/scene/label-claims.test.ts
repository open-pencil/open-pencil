import { expect, test } from 'bun:test'

import { labelClaims } from '#pixso/scene/label-claims.ts'

const master = { guid: { sessionID: 1, localID: 1 } }
const source = { guid: { sessionID: 1, localID: 2 } }
const size = { x: 80, y: 20 }
const root = { guidPath: { guids: [master.guid] }, size, name: 'Label' }
const clearedFont = {
  guidPath: { guids: [source.guid] },
  fontName: { family: 'Inter', style: 'Regular', postscript: '' },
  fontSize: 14,
  fontVersion: '',
  letterSpacing: undefined,
  lineHeight: undefined,
  inheritTextStyleID: { sessionID: 0xffffffff, localID: 0xffffffff }
}

test('admits a rename but not a sizing override without its font claim', () => {
  const resolve = () => undefined
  const renamed = { ...root, symbolData: { symbolOverrides: [root] } }
  expect(labelClaims(renamed, master, source, resolve)?.rootFields).toEqual(['name'])
  const sizing = { ...root, stackPrimarySizing: 'RESIZE_TO_FIT' }
  expect(
    labelClaims({ ...renamed, symbolData: { symbolOverrides: [sizing] } }, master, source, resolve)
  ).toBeUndefined()
})

test('keeps cleared style metrics and rejects an unproved extra font edit', () => {
  const resolve = () => undefined
  const raw = { ...root, symbolData: { symbolOverrides: [root, clearedFont] } }
  expect(labelClaims(raw, master, source, resolve)?.style).toEqual({
    id: null,
    family: 'Inter',
    style: 'Regular',
    size: 14
  })
  const tracking = { ...clearedFont, textTracking: 1 }
  expect(
    labelClaims(
      { ...raw, symbolData: { symbolOverrides: [root, tracking] } },
      master,
      source,
      resolve
    )
  ).toBeUndefined()
})
