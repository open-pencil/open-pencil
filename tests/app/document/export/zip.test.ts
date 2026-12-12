import { expect, test } from 'bun:test'

import { unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import { bundleExportFiles } from '@/app/document/export/zip'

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
