import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { programNotices } from '#release/cli-binary/notices'
import type { NoticedArtifact } from '#release/notices/artifacts'

const BUN_LICENSE = 'Bun itself is MIT-licensed.\n\n## JavaScriptCore\n\nLGPL-2.'

const ENGINE: NoticedArtifact = {
  name: 'engine.wasm',
  manifest: 'packages/engine/crate/Cargo.toml',
  deny: 'packages/engine/deny.toml',
  targets: ['wasm32-unknown-unknown'],
  directory: 'packages/engine',
  notices: 'wasm/THIRD-PARTY-NOTICES.md'
}

async function write(path: string, text: string): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text)
  return path
}

function manifest(fields: Record<string, unknown>): string {
  return JSON.stringify(fields)
}

/**
 * A workspace whose program bundles an MIT package, a nested folder of it with an unnamed
 * manifest, its own code, code adapted from others, a fork's build, an engine's compiled crates,
 * and a font.
 */
async function workspace() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'program-notices-')))
  await write(
    join(root, 'package.json'),
    manifest({
      name: 'root',
      workspaces: ['packages/own', 'packages/adapted', 'packages/fork', 'packages/engine']
    })
  )
  const pkg = (directory: string, fields: Record<string, unknown>) =>
    write(join(root, directory, 'package.json'), manifest(fields))
  await pkg('packages/own', { name: '@x/own', version: '1.0.0', license: 'MIT' })
  await pkg('packages/adapted', { name: '@x/adapted', version: '1.0.0', license: 'MIT' })
  await write(join(root, 'packages/adapted/NOTICE'), 'Adapted runtime, copyright its authors')
  await pkg('packages/fork', { name: '@x/fork', version: '1.0.0', license: 'MIT' })
  await write(join(root, 'packages/fork/release.json'), '{}')
  await write(join(root, 'packages/fork/dist/THIRD-PARTY-NOTICES.md'), 'Skia: BSD-3-Clause')
  await pkg('packages/engine', { name: '@x/engine', version: '1.0.0', license: 'MIT' })
  await pkg('node_modules/dep', { name: 'dep', version: '2.0.0', license: 'MIT' })
  await write(join(root, 'node_modules/dep/LICENSE'), 'MIT License, dep authors')
  await write(join(root, 'node_modules/dep/dist/esm/package.json'), manifest({ type: 'module' }))
  const files = await Promise.all([
    write(join(root, 'node_modules/dep/dist/esm/index.js'), ''),
    write(join(root, 'packages/own/dist/index.js'), ''),
    write(join(root, 'packages/adapted/dist/index.js'), ''),
    write(join(root, 'packages/fork/dist/fork.wasm'), ''),
    write(join(root, 'packages/engine/wasm/engine.wasm'), ''),
    write(join(root, 'packages/own/assets/Sans-Regular.ttf'), '')
  ])
  await write(join(root, 'packages/own/assets/Sans-OFL.txt'), 'Copyright Sans authors\n\nOFL-1.1')
  return { root, files }
}

describe('program notices', () => {
  test('carry Bun, the bundled packages, adapted code, forks, crates, and fonts', async () => {
    const { root, files } = await workspace()
    await write(join(root, 'packages/engine/wasm/THIRD-PARTY-NOTICES.md'), 'taffy: MIT')

    const notices = programNotices({
      root,
      files,
      bunLicense: BUN_LICENSE,
      bunVersion: '1.5.0',
      artifacts: [ENGINE]
    })

    expect([...notices.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading)).toEqual([
      'Bun 1.5.0',
      '@x/adapted 1.0.0',
      '@x/engine 1.0.0',
      '@x/fork 1.0.0',
      'dep 2.0.0',
      'Sans font'
    ])
    // Bun's own headings sit under its section.
    expect(notices).toContain('### JavaScriptCore')
    for (const text of [
      'MIT License, dep authors',
      'Adapted runtime, copyright its authors',
      'Skia: BSD-3-Clause',
      'taffy: MIT',
      'Copyright Sans authors'
    ]) {
      expect(notices).toContain(text)
    }
    expect(notices).not.toContain('@x/own')
  })

  test('refuse a package under a license outside the allowlist', async () => {
    const { root, files } = await workspace()
    await write(join(root, 'packages/engine/wasm/THIRD-PARTY-NOTICES.md'), 'taffy: MIT')
    await write(
      join(root, 'node_modules/copyleft/package.json'),
      manifest({ name: 'copyleft', version: '1.0.0', license: 'GPL-3.0-only' })
    )
    const bundled = [...files, await write(join(root, 'node_modules/copyleft/index.js'), '')]

    expect(() =>
      programNotices({ root, files: bundled, bunLicense: BUN_LICENSE, artifacts: [ENGINE] })
    ).toThrow('Licenses not allowed: copyleft')
  })

  test("refuse an engine whose crates' notices were not written", async () => {
    const { root, files } = await workspace()
    expect(() =>
      programNotices({ root, files, bunLicense: BUN_LICENSE, artifacts: [ENGINE] })
    ).toThrow('wasm/THIRD-PARTY-NOTICES.md is missing; run notices first')
  })

  test('refuse fonts without their license beside them', async () => {
    const { root, files } = await workspace()
    await write(join(root, 'packages/engine/wasm/THIRD-PARTY-NOTICES.md'), 'taffy: MIT')
    const font = await write(join(root, 'packages/own/fonts/Serif.ttf'), '')
    expect(() =>
      programNotices({
        root,
        files: [...files, font],
        bunLicense: BUN_LICENSE,
        artifacts: [ENGINE]
      })
    ).toThrow('holds fonts but no *-OFL.txt license')
  })
})
