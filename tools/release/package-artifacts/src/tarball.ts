import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { unpack } from '@publint/pack'

import { collectExportTargets } from './manifest/exports'
import { parsePackageManifest } from './manifest/read'
import type { PackageManifest } from './manifest/types'

export interface TarballDiagnostic {
  field: string
  message: string
  packageName: string
  tarballPath: string
}

export interface TarballInspection {
  diagnostics: TarballDiagnostic[]
  entries: Set<string>
  manifest: PackageManifest
  tarballPath: string
}

/** Each command a package installs and its file; npm names a string `bin` for the bare name. */
export function packageBinTargets(manifest: PackageManifest): Record<string, string> {
  if (typeof manifest.bin === 'string') {
    return { [manifest.name.replace(/^@[^/]+\//, '')]: manifest.bin }
  }
  return manifest.bin ?? {}
}

export function packageExportTargetPaths(manifest: Pick<PackageManifest, 'exports'>): string[] {
  return collectExportTargets(manifest.exports).map(({ target }) => target)
}

export interface TarballContents {
  entries: Set<string>
  manifest: PackageManifest
}

/** Decompress and read a package tarball in-process; no `tar` executable is involved. */
export async function readTarball(tarballPath: string): Promise<TarballContents> {
  const { files } = await unpack(await readFile(tarballPath))
  const entries = new Set(files.map(({ name }) => name))
  const manifestFile = files.find(({ name }) => name === 'package/package.json')
  if (!manifestFile) throw new Error(`${tarballPath}: package/package.json is missing`)
  const manifest = parsePackageManifest(
    new TextDecoder().decode(manifestFile.data),
    `${tarballPath}: package/package.json`
  )
  return { entries, manifest }
}

function exportTargetPattern(target: string): RegExp {
  const escaped = target.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`)
}

function targetExists(entries: Set<string>, target: string): boolean {
  const relativeTarget = target.replace(/^\.\//, '')
  if (relativeTarget.startsWith('/') || relativeTarget.split('/').includes('..')) return false
  if (!relativeTarget.includes('*')) return entries.has(`package/${relativeTarget}`)
  const pattern = exportTargetPattern(relativeTarget)
  return [...entries].some((entry) =>
    entry.startsWith('package/') ? pattern.test(entry.slice('package/'.length)) : false
  )
}

export async function inspectTarball(tarballPath: string): Promise<TarballInspection> {
  const { entries, manifest } = await readTarball(tarballPath)
  const diagnostics: TarballDiagnostic[] = []
  const report = (field: string, message: string) =>
    diagnostics.push({ field, message, packageName: manifest.name, tarballPath })

  for (const field of ['main', 'types'] as const) {
    const target = manifest[field]
    if (target && !targetExists(entries, target)) report(field, `target is missing (${target})`)
  }
  for (const [name, target] of Object.entries(packageBinTargets(manifest))) {
    if (!targetExists(entries, target)) report(`bin.${name}`, `target is missing (${target})`)
  }
  for (const { field, target } of collectExportTargets(manifest.exports, ['exports'])) {
    if (!targetExists(entries, target)) report(field, `target is missing (${target})`)
  }
  return { diagnostics, entries, manifest, tarballPath }
}

export async function inspectTarballDirectory(directory: string): Promise<TarballInspection[]> {
  const tarballs = (await readdir(directory))
    .filter((name) => name.endsWith('.tgz'))
    .sort()
    .map((name) => join(directory, name))
  return await Promise.all(tarballs.map(inspectTarball))
}

function formatDiagnostic(diagnostic: TarballDiagnostic): string {
  return `${diagnostic.packageName}: ${diagnostic.field} ${diagnostic.message}`
}

export async function validateTarballBinTargets(tarballPath: string): Promise<void> {
  const inspection = await inspectTarball(tarballPath)
  const diagnostics = inspection.diagnostics.filter(({ field }) => field.startsWith('bin'))
  if (diagnostics.length > 0) throw new Error(diagnostics.map(formatDiagnostic).join('\n'))
}

export async function validateTarballExportTargets(tarballPath: string): Promise<void> {
  const inspection = await inspectTarball(tarballPath)
  const diagnostics = inspection.diagnostics.filter(({ field }) => field.startsWith('exports'))
  if (diagnostics.length > 0) throw new Error(diagnostics.map(formatDiagnostic).join('\n'))
}

export async function validatePackedTarballs(directory: string): Promise<void> {
  const inspections = await inspectTarballDirectory(directory)
  if (inspections.length === 0) throw new Error(`No package tarballs found in ${directory}`)
  const diagnostics = inspections.flatMap(({ diagnostics }) => diagnostics)
  if (diagnostics.length > 0) throw new Error(diagnostics.map(formatDiagnostic).join('\n'))
}
