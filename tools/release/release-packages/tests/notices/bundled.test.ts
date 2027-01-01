import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { bundledNotices } from '#release/notices/tsdown'
import { build } from 'tsdown'

async function write(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text)
}

/** A workspace package whose build bundles `dep`, published under `license`. */
async function workspace(license: string) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bundled-notices-')))
  const own = join(root, 'packages/own')
  const dep = join(root, 'node_modules/dep')
  await write(join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/own'] }))
  await write(join(own, 'package.json'), JSON.stringify({ name: '@x/own', type: 'module' }))
  await write(join(own, 'index.js'), "import { greet } from 'dep'\ngreet()\n")
  await write(
    join(dep, 'package.json'),
    JSON.stringify({ name: 'dep', version: '2.0.0', license, type: 'module', main: 'index.js' })
  )
  await write(join(dep, 'index.js'), "export function greet() {\n  console.log('hello')\n}\n")
  await write(join(dep, 'LICENSE'), 'Copyright dep authors')
  return { root, own }
}

function bundle({ root, own }: { root: string; own: string }) {
  return build({
    cwd: own,
    config: false,
    entry: ['index.js'],
    dts: false,
    logLevel: 'silent',
    deps: { alwaysBundle: [/./], onlyBundle: false },
    plugins: [bundledNotices(root)]
  })
}

describe('bundled notices', () => {
  test("are written beside the build with each bundled package's license", async () => {
    const project = await workspace('MIT')
    await bundle(project)
    const notices = await Bun.file(join(project.own, 'dist/THIRD-PARTY-NOTICES.md')).text()
    expect(notices).toContain('## dep 2.0.0')
    expect(notices).toContain('Copyright dep authors')
    expect(notices).not.toContain('@x/own')
  })

  test('fail the build on a license outside the allowlist', async () => {
    const project = await workspace('GPL-3.0-only')
    await expect(bundle(project)).rejects.toThrow('Licenses not allowed: dep')
  })
})
