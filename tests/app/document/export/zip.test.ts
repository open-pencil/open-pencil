import { expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { bundleExportFiles } from '@/app/document/export/zip'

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
