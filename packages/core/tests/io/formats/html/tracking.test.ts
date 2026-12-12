import { beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { SceneGraph } from '@open-pencil/scene-graph'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { applyFontTracking } from '#core/io/formats/html/tracking'
import { fontManager } from '#core/text/font/manager'

const UNITS_PER_EM = 2048
/** The normal track at 13 px and 80 px, as SF Pro's `trak` sets them. */
const TRACK_13 = -12
const TRACK_80 = 0

/** A `trak` table with one normal horizontal track: −12 units at 13 px, none at 80 px. */
function normalTrak(): Uint8Array {
  const table = new Uint8Array(40)
  const view = new DataView(table.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(6, 12)
  view.setUint16(12, 1)
  view.setUint16(14, 2)
  view.setUint32(16, 28)
  view.setUint16(26, 36)
  view.setInt32(28, 13 * 0x10000)
  view.setInt32(32, 80 * 0x10000)
  view.setInt16(36, TRACK_13)
  view.setInt16(38, TRACK_80)
  return table
}

/** `font` with `table` added under `tag`, its other tables where they were. */
function withTable(font: Uint8Array, tag: string, table: Uint8Array): ArrayBuffer {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  const count = view.getUint16(4)
  const shift = 16
  const tableAt = Math.ceil((font.byteLength + shift) / 4) * 4
  const out = new Uint8Array(tableAt + table.byteLength)
  const outView = new DataView(out.buffer)
  out.set(font.subarray(0, 12 + count * 16))
  out.set(font.subarray(12 + count * 16), 12 + count * 16 + shift)
  outView.setUint16(4, count + 1)
  for (let index = 0; index < count; index++) {
    const record = 12 + index * 16
    outView.setUint32(record + 8, view.getUint32(record + 8) + shift)
  }
  const record = 12 + count * 16
  out.set(new TextEncoder().encode(tag), record)
  outView.setUint32(record + 8, tableAt)
  outView.setUint32(record + 12, table.byteLength)
  out.set(table, tableAt)
  return out.buffer
}

beforeAll(async () => {
  const inter = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
  await fontManager.markLoaded('Tracked Sans', 'Regular', withTable(inter, 'trak', normalTrak()))
})

describe('applyFontTracking', () => {
  test('adds the tracking the font sets at the text’s size to its letter spacing', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const text = graph.createNode('TEXT', pageId, {
      text: 'Wikipedia',
      fontFamily: 'Tracked Sans',
      fontSize: 13,
      letterSpacing: pixelLength(1)
    })

    applyFontTracking(graph, [pageId])

    expect(text.letterSpacing).toEqual(pixelLength(1 + (TRACK_13 / UNITS_PER_EM) * 13))
  })

  test('tracks a run at another size for its own, and leaves a font without trak alone', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const text = graph.createNode('TEXT', pageId, {
      text: 'Big plain',
      fontFamily: 'Tracked Sans',
      fontSize: 13,
      letterSpacing: pixelLength(1),
      styleRuns: [
        { start: 0, length: 3, style: { fontSize: 80 } },
        { start: 4, length: 5, style: { fontFamily: 'Inter', letterSpacing: pixelLength(2) } }
      ]
    })

    applyFontTracking(graph, [pageId])

    // 80 px is tracked by nothing, so it keeps the spacing the text had before its own tracking.
    expect(text.styleRuns[0].style.letterSpacing).toEqual(pixelLength(1 + TRACK_80))
    expect(text.styleRuns[1].style.letterSpacing).toEqual(pixelLength(2))
  })
})
