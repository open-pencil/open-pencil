import { expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { bundleExportFiles } from '@/app/document/export/zip'

test('keeps the PNG bytes in a mixed ZIP and compresses the SVG', () => {
  const png = Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6SsAAAAASUVORK5CYII='
  )
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const archive = bundleExportFiles([
    { bytes: png, fileName: 'Board.PNG' },
    { bytes: svg, fileName: 'Board.svg' }
  ])
  const methods: Array<[string, number]> = []
  const files = unzipSync(archive, {
    filter(file) {
      methods.push([file.name, file.compression])
      return true
    }
  })

  expect(methods).toEqual([
    ['Board.PNG', 0],
    ['Board.svg', 8]
  ])
  expect(files['Board.PNG']).toEqual(png)
  expect(files['Board.svg']).toEqual(svg)
})
