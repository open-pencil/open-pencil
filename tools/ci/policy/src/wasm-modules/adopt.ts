import { spawnSync } from 'node:child_process'
import { access, copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

/** A package folder name, which is all a downloaded module may name to be placed. */
const PACKAGE = /^[a-z0-9][a-z0-9-]*$/
const MODULE = /^[a-z0-9][a-z0-9-]*\.wasm$/

/** Whether the module now in a package's `wasm/` was built from the sources checked out. */
export type ModuleCheck = (root: string, pkg: string) => boolean

/** The package's own build script, which compares the module's stamp with its sources. */
const checkWithBuildScript: ModuleCheck = (root, pkg) =>
  spawnSync('bun', [join('packages', pkg, 'scripts', 'wasm.ts'), '--check'], {
    cwd: root,
    stdio: 'ignore'
  }).status === 0

async function entries(dir: string): Promise<string[]> {
  return readdir(dir).catch(() => [])
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

/**
 * Places the WebAssembly modules a pull request's CI built, `<from>/<package>/wasm/<name>.wasm`
 * with its `.sha256` stamp, into `<root>/packages/<package>/wasm` wherever that has none, as
 * when its cache missed, and keeps one only when the package's build script finds it built from
 * the sources checked out: a base that changed them since leaves the module to be built again.
 * A module there already is kept. Returns the paths placed.
 */
export async function adoptModules(
  from: string,
  root: string,
  check: ModuleCheck = checkWithBuildScript
): Promise<string[]> {
  const placed: string[] = []
  for (const pkg of (await entries(from)).filter((name) => PACKAGE.test(name))) {
    // Only a package of this workspace that builds a module; its `wasm/` is absent until filled.
    if (!(await exists(join(root, 'packages', pkg, 'scripts', 'wasm.ts')))) continue
    const target = join(root, 'packages', pkg, 'wasm')
    const created = !(await exists(target))
    const present = await entries(target)
    const source = join(from, pkg, 'wasm')
    const files = await entries(source)
    for (const name of files.filter((file) => MODULE.test(file))) {
      const stamp = `${name}.sha256`
      if (present.includes(name) || !files.includes(stamp)) continue
      await mkdir(target, { recursive: true })
      await copyFile(join(source, stamp), join(target, stamp))
      await copyFile(join(source, name), join(target, name))
      if (check(root, pkg)) {
        placed.push(join('packages', pkg, 'wasm', name))
      } else {
        await rm(join(target, name), { force: true })
        await rm(join(target, stamp), { force: true })
      }
    }
    // A folder only this made stays absent, so the cache keeps nothing for its sources.
    if (created && (await entries(target)).length === 0)
      await rm(target, { recursive: true, force: true })
  }
  return placed
}

if (import.meta.main) {
  const [from] = process.argv.slice(2)
  if (!from) throw new Error('Usage: adopt.ts <downloaded modules folder>')
  const placed = await adoptModules(from, process.cwd())
  console.log(
    placed.length > 0
      ? `Took ${placed.join(', ')} from the pull request's CI`
      : "Took no modules from the pull request's CI"
  )
}
