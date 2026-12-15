import { afterEach, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { adoptModules } from '#ci/wasm-modules/adopt'

const folders: string[] = []
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })))
})

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), 'adopt-'))
  folders.push(path)
  return path
}

async function write(path: string, text: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text)
}

/** A workspace whose named packages build modules, and a download with a stamped module for each. */
async function setup(packages: string[], downloaded: string[]) {
  const root = await folder()
  const from = await folder()
  for (const pkg of packages) await write(join(root, 'packages', pkg, 'scripts', 'wasm.ts'), '')
  for (const pkg of downloaded) {
    await write(join(from, pkg, 'wasm', `${pkg}.wasm`), `pull request ${pkg}`)
    await write(join(from, pkg, 'wasm', `${pkg}.wasm.sha256`), `stamp ${pkg}`)
  }
  return { root, from }
}

const current = () => true

test('places a module and its stamp where the package has none', async () => {
  const { root, from } = await setup(['fig'], ['fig'])
  expect(await adoptModules(from, root, current)).toEqual([
    join('packages', 'fig', 'wasm', 'fig.wasm')
  ])
  const target = join(root, 'packages', 'fig', 'wasm')
  expect(await readFile(join(target, 'fig.wasm'), 'utf8')).toBe('pull request fig')
  expect(await readFile(join(target, 'fig.wasm.sha256'), 'utf8')).toBe('stamp fig')
})

test('removes a module its build script finds built from other sources', async () => {
  const { root, from } = await setup(['fig'], ['fig'])
  const checked: string[] = []
  const stale = (_root: string, pkg: string) => {
    checked.push(pkg)
    return false
  }
  expect(await adoptModules(from, root, stale)).toEqual([])
  expect(checked).toEqual(['fig'])
  const gone = (name: string) =>
    access(join(root, 'packages', 'fig', 'wasm', name)).then(
      () => false,
      () => true
    )
  expect(await gone('fig.wasm')).toBe(true)
  expect(await gone('fig.wasm.sha256')).toBe(true)
  // Nor the folder, which a cache would otherwise save empty under its sources' key.
  expect(await gone('')).toBe(true)
})

test('keeps a module a cache restored', async () => {
  const { root, from } = await setup(['fig'], ['fig'])
  await write(join(root, 'packages', 'fig', 'wasm', 'fig.wasm'), 'cached')
  expect(await adoptModules(from, root, current)).toEqual([])
  expect(await readFile(join(root, 'packages', 'fig', 'wasm', 'fig.wasm'), 'utf8')).toBe('cached')
})

test('places nothing outside the packages that build modules, nor a module without its stamp', async () => {
  const { root, from } = await setup(['scene-graph'], ['fig'])
  await write(join(from, 'scene-graph', 'wasm', 'scene-graph.wasm'), 'no stamp')
  await write(join(from, '..evil', 'wasm', 'x.wasm'), 'x')
  expect(await adoptModules(from, root, current)).toEqual([])
  expect(await adoptModules(join(from, 'missing'), root, current)).toEqual([])
})
