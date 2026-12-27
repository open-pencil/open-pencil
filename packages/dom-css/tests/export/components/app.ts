import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { uniq } from 'es-toolkit/array'

/** A folder generated components are written into, the packages they import linked beside them. */
export interface LinkedApp {
  /** A new folder for one export in the app, made with the app on first use. */
  folder(name: string): Promise<string>
  /**
   * Removes the app once a test file is done with it: each file that generates components calls
   * it in `afterAll`, since the files of a run share the app, and the next makes its own.
   */
  remove(): Promise<void>
}

/** An app whose `node_modules` links `packages`, made under the temporary folder as `prefix…`. */
export function linkedApp(prefix: string, packages: readonly string[]): LinkedApp {
  let app: Promise<string> | undefined
  const make = async () => {
    const root = await mkdtemp(join(tmpdir(), prefix))
    const scopes = uniq(
      packages.filter((name) => name.startsWith('@')).map((name) => dirname(name))
    )
    await mkdir(join(root, 'node_modules'))
    for (const scope of scopes) await mkdir(join(root, 'node_modules', scope))
    for (const name of packages)
      await symlink(
        dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)),
        join(root, 'node_modules', name)
      )
    return root
  }
  return {
    async folder(name) {
      app ??= make()
      // Bun caches a folder's listing once it imports from it, so each export gets its own.
      return mkdtemp(join(await app, `${name}-`))
    },
    async remove() {
      const root = await app
      app = undefined
      if (root) await rm(root, { recursive: true, force: true })
    }
  }
}
