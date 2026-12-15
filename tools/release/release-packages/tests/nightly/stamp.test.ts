import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { stampNightlyVersion } from '#release/nightly/stamp'

async function readJSON(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'))
}

test('writes the nightly version where the editor, the bundles, and the npm packages read it, keeping the rest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nightly-stamp-'))
  try {
    await mkdir(join(root, 'desktop'))
    await mkdir(join(root, 'packages/mcp'), { recursive: true })
    await mkdir(join(root, 'packages/internal'), { recursive: true })
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'open-pencil',
        version: '0.17.0-beta.5',
        workspaces: ['packages/mcp', 'packages/internal']
      })
    )
    await writeFile(
      join(root, 'desktop/tauri.conf.json'),
      JSON.stringify({ productName: 'OpenPencil', version: '0.17.0-beta.5' })
    )
    await writeFile(
      join(root, 'packages/mcp/package.json'),
      JSON.stringify({ name: '@open-pencil/mcp', version: '0.17.0-beta.5' })
    )
    await writeFile(
      join(root, 'packages/internal/package.json'),
      JSON.stringify({ name: '@open-pencil/internal', version: '0.0.0', private: true })
    )
    await stampNightlyVersion(root, '0.17.0-nightly.20261116')
    expect(await readJSON(join(root, 'package.json'))).toEqual({
      name: 'open-pencil',
      version: '0.17.0-nightly.20261116',
      workspaces: ['packages/mcp', 'packages/internal']
    })
    expect(await readJSON(join(root, 'desktop/tauri.conf.json'))).toEqual({
      productName: 'OpenPencil',
      version: '0.17.0-nightly.20261116'
    })
    expect(await readJSON(join(root, 'packages/mcp/package.json'))).toEqual({
      name: '@open-pencil/mcp',
      version: '0.17.0-nightly.20261116'
    })
    expect(await readJSON(join(root, 'packages/internal/package.json'))).toEqual({
      name: '@open-pencil/internal',
      version: '0.0.0',
      private: true
    })
    await expect(stampNightlyVersion(root, '0.17.0')).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
