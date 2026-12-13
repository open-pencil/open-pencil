import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { nightlyVersionSchema } from '#release/version'
import * as v from 'valibot'

import { discoverPublicPackages } from '@open-pencil/package-artifacts-tools'

/** Where a build reads its version: the editor from the root manifest, the bundles from Tauri's config. */
const STAMPED_FILES = ['package.json', 'desktop/tauri.conf.json'] as const

const versionedSchema = v.pipe(v.string(), v.parseJson(), v.looseObject({ version: v.string() }))

/**
 * Writes a nightly's version into the build's checkout, which never commits it: master keeps the
 * version of the release it heads for, and a nightly is a build of it. The public packages take
 * it too, since the nightly publishes them to npm, where the desktop app finds an MCP server of
 * its own version.
 */
export async function stampNightlyVersion(root: string, version: string): Promise<string[]> {
  v.parse(nightlyVersionSchema, version)
  const packages = await discoverPublicPackages(root)
  const files = [
    ...STAMPED_FILES,
    ...packages.map(({ directory }) => join(directory, 'package.json'))
  ]
  for (const file of files) {
    const path = join(root, file)
    const manifest = v.parse(versionedSchema, await readFile(path, 'utf8'))
    await writeFile(path, `${JSON.stringify({ ...manifest, version }, null, 2)}\n`)
  }
  return files
}

if (import.meta.main) {
  const files = await stampNightlyVersion(process.cwd(), process.env.RELEASE_VERSION ?? '')
  console.log(`Stamped ${process.env.RELEASE_VERSION} into ${files.join(', ')}`)
}
