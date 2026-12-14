import { join } from 'node:path'

import { readPackageJSON } from 'pkg-types'
import * as v from 'valibot'

import { maxOf } from '@open-pencil/std/arrays'

import { readPackageManifest } from '../manifest/read'
import type { PackageManifest, WorkspacePackage } from '../manifest/types'
import { parseWorkspace } from './schema'

/** What a package needs built before it: a build may run what it lists only for development. */
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies'
] as const satisfies ReadonlyArray<keyof PackageManifest>

export async function discoverPublicPackages(root: string): Promise<WorkspacePackage[]> {
  const rootManifest = await readPackageJSON(join(root, 'package.json'))
  const packages: WorkspacePackage[] = []

  const { workspaces } = parseWorkspace(rootManifest, root)
  for (const directory of workspaces) {
    const raw = await readPackageJSON(join(root, directory, 'package.json'))
    if (raw.private === true) continue
    const manifest = await readPackageManifest(join(root, directory, 'package.json'))
    packages.push({ directory, manifest })
  }

  return packages
}

const jsonSchema = v.pipe(v.string(), v.parseJson())
const namedManifestSchema = v.pipe(
  jsonSchema,
  v.looseObject({ name: v.string(), private: v.optional(v.boolean()) })
)

/**
 * The names of the public packages a workspace declares, with its manifests read through `read`
 * by their path from the root, such as from a commit instead of a checkout.
 */
export async function publicPackageNames(
  read: (path: string) => Promise<string>
): Promise<string[]> {
  const { workspaces } = parseWorkspace(
    v.parse(jsonSchema, await read('package.json')),
    'package.json'
  )
  const manifests = await Promise.all(
    workspaces.map(async (directory) =>
      v.parse(namedManifestSchema, await read(`${directory}/package.json`))
    )
  )
  return manifests.filter((manifest) => manifest.private !== true).map(({ name }) => name)
}

export function orderPackagesByDependencies(packages: WorkspacePackage[]): WorkspacePackage[] {
  const packageByName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]))
  const permanent = new Set<string>()
  const temporary = new Set<string>()
  const ordered: WorkspacePackage[] = []

  function visit(pkg: WorkspacePackage, path: string[]): void {
    const name = pkg.manifest.name
    if (permanent.has(name)) return
    if (temporary.has(name)) {
      throw new Error(`Workspace dependency cycle: ${[...path, name].join(' -> ')}`)
    }

    temporary.add(name)
    for (const field of DEPENDENCY_FIELDS) {
      const dependencies = pkg.manifest[field]
      if (!dependencies) continue
      for (const dependencyName of Object.keys(dependencies).sort()) {
        const dependency = packageByName.get(dependencyName)
        if (dependency) visit(dependency, [...path, name])
      }
    }
    temporary.delete(name)
    permanent.add(name)
    ordered.push(pkg)
  }

  for (const pkg of packages) visit(pkg, [])
  return ordered
}

/**
 * The packages named and every workspace package they need built before them, in the given order;
 * a name that is not a workspace package is an error, so a typo does not build nothing.
 */
export function packagesWithDependencies(
  packages: WorkspacePackage[],
  names: readonly string[]
): WorkspacePackage[] {
  const packageByName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg]))
  const needed = new Set<string>()
  const pending = [...names]
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (needed.has(name)) continue
    const pkg = packageByName.get(name)
    if (!pkg) {
      if (names.includes(name)) throw new Error(`No public workspace package is named ${name}`)
      continue
    }
    needed.add(name)
    for (const field of DEPENDENCY_FIELDS) {
      for (const dependency of Object.keys(pkg.manifest[field] ?? {})) pending.push(dependency)
    }
  }
  return packages.filter((pkg) => needed.has(pkg.manifest.name))
}

/**
 * Packages grouped into levels: each level depends only on earlier ones, so a level's packages
 * can build at the same time.
 */
export function groupPackagesByDependencyLevel(packages: WorkspacePackage[]): WorkspacePackage[][] {
  const levelByName = new Map<string, number>()
  const levels: WorkspacePackage[][] = []
  for (const pkg of orderPackagesByDependencies(packages)) {
    const dependencyLevels = DEPENDENCY_FIELDS.flatMap((field) =>
      Object.keys(pkg.manifest[field] ?? {}).flatMap((name) => levelByName.get(name) ?? [])
    )
    const level = dependencyLevels.length > 0 ? maxOf(dependencyLevels) + 1 : 0
    levelByName.set(pkg.manifest.name, level)
    ;(levels[level] ??= []).push(pkg)
  }
  return levels
}
