import { describe, expect, test } from 'bun:test'

import { mcpFolderRows } from '@/app/automation/mcp/settings/tree'

describe('mcpFolderRows', () => {
  test('puts each folder under the innermost listed folder that holds it', () => {
    const rows = mcpFolderRows([
      { path: '/work/site', trusted: false },
      { path: '/work/app/assets/icons', trusted: true },
      { path: '/work/app', trusted: true },
      { path: '/work/app-old', trusted: false },
      { path: '/work/app/assets', trusted: false }
    ])
    expect(rows.map(({ name, depth, trusted }) => [name, depth, trusted])).toEqual([
      ['/work/app', 0, true],
      ['assets', 1, false],
      ['icons', 2, true],
      ['/work/app-old', 0, false],
      ['/work/site', 0, false]
    ])
  })

  test('names a folder inside another by the path between them', () => {
    const rows = mcpFolderRows([
      { path: '/work', trusted: false },
      { path: '/work/app/assets', trusted: true }
    ])
    expect(rows[1]).toEqual({
      path: '/work/app/assets',
      trusted: true,
      depth: 1,
      name: 'app/assets'
    })
  })

  test('nests Windows folders', () => {
    const rows = mcpFolderRows([
      { path: 'C:\\Users\\me\\work\\app', trusted: true },
      { path: 'C:\\Users\\me\\work', trusted: false }
    ])
    expect(rows.map(({ name, depth }) => [name, depth])).toEqual([
      ['C:\\Users\\me\\work', 0],
      ['app', 1]
    ])
  })
})
