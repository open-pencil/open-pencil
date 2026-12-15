import { expect, test } from 'bun:test'

import { unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import { bundleExportFiles, createZipEntryNamer } from '@/app/document/export/zip'

const STORED = 0
const DEFLATED = 8

test('deflates text and stores files that are compressed already', () => {
  const png = toUint8Array(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6SsAAAAASUVORK5CYII='
  )
  const pdf = new TextEncoder().encode('%PDF-1.7\n%%EOF\n')
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const archive = bundleExportFiles([
    { bytes: png, fileName: 'Board.png' },
    { bytes: pdf, fileName: 'Board.pdf' },
    { bytes: svg, fileName: 'Board.svg', text: true }
  ])
  const methods: Array<[string, number]> = []
  const files = unzipSync(archive, {
    filter(file) {
      methods.push([file.name, file.compression])
      return true
    }
  })

  expect(methods).toEqual([
    ['Board.png', STORED],
    ['Board.pdf', STORED],
    ['Board.svg', DEFLATED]
  ])
  expect(files['Board.png']).toEqual(png)
  expect(files['Board.pdf']).toEqual(pdf)
  expect(files['Board.svg']).toEqual(svg)
})

test('names export entries uniquely on case-insensitive filesystems', () => {
  const names = ['Logo@1x.png', 'Logo@1x (2).PNG', 'logo@1x.png', 'LOGO@1X.PNG']
  const archive = unzipSync(
    bundleExportFiles(names.map((fileName, index) => ({ fileName, bytes: Uint8Array.of(index) })))
  )

  expect(Object.entries(archive).map(([name, bytes]) => [name, bytes[0]])).toEqual([
    ['Logo@1x.png', 0],
    ['Logo@1x (2).PNG', 1],
    ['logo@1x (3).png', 2],
    ['LOGO@1X (4).PNG', 3]
  ])
})

test('replaces Windows filename punctuation before resolving duplicate names', () => {
  const archive = unzipSync(
    bundleExportFiles([
      { fileName: 'Draft?@1x.png', bytes: Uint8Array.of(1) },
      { fileName: 'Draft_@1x.png', bytes: Uint8Array.of(2) }
    ])
  )
  expect(Object.entries(archive).map(([name, bytes]) => [name, bytes[0]])).toEqual([
    ['Draft_@1x.png', 1],
    ['Draft_@1x (2).png', 2]
  ])
})

test('names entries Windows refuses or would merge so each extracts as its own file', () => {
  const names = ['CON.png', 'Draft..png', 'Draft.png', 'Caf\u00e9.png', 'Cafe\u0301.png', '../.env']
  const archive = unzipSync(
    bundleExportFiles(names.map((fileName, index) => ({ fileName, bytes: Uint8Array.of(index) })))
  )

  expect(Object.entries(archive).map(([name, bytes]) => [name, bytes[0]])).toEqual([
    ['CON_.png', 0],
    ['Draft.png', 1],
    ['Draft (2).png', 2],
    ['Caf\u00e9.png', 3],
    ['Caf\u00e9 (2).png', 4],
    ['_.env', 5]
  ])
})

test('keeps the scale of names already shortened, and joins names that differ only in case folding', () => {
  const base = 'A'.repeat(80)
  const names = [
    `${base}@1x.png`,
    `${base}@2x.png`,
    '\u03a3.svg',
    '\u03c2.svg',
    '\u1e9e.svg',
    'ss.svg'
  ]
  const entries = Object.keys(
    unzipSync(bundleExportFiles(names.map((fileName) => ({ fileName, bytes: Uint8Array.of(0) }))))
  )

  expect(entries).toEqual([
    `${base}@1x.png`,
    `${base}@2x.png`,
    '\u03a3.svg',
    '\u03c2 (2).svg',
    '\u1e9e.svg',
    'ss (2).svg'
  ])
})

test('keeps the names it gave when the bundle names them again, as the export notice shows them', () => {
  const name = createZipEntryNamer()
  const layer = `${'A'.repeat(237)}@1x.png`
  const named = [name(layer), name(layer)]
  const archive = unzipSync(
    bundleExportFiles(named.map((fileName) => ({ fileName, bytes: Uint8Array.of(0) })))
  )

  expect(named[1]).toEndWith('@1x (2).png')
  expect(Object.keys(archive)).toEqual(named)
})
