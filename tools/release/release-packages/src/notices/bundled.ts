import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { NoticedArtifact } from '#release/notices/artifacts'
import {
  installedPackageEntry,
  licenseAllowed,
  noticeSection,
  readManifest,
  workspaceNotices,
  workspacePackages,
  type NoticeEntry
} from '#release/notices/npm'
import { uniq } from 'es-toolkit'

import { compareCodeUnits } from '@open-pencil/std/strings'

/**
 * The installed package a bundled file belongs to: the nearest folder with a named manifest below
 * the workspace root, as packages keep unnamed ones in their folders to set a module type.
 */
function packageOf(file: string, root: string): string | null {
  for (let directory = dirname(file); directory !== root; directory = dirname(directory)) {
    if (directory === dirname(directory)) return null
    if (existsSync(join(directory, 'package.json')) && readManifest(directory).name) {
      return realpathSync(directory)
    }
  }
  return null
}

/** The notices of the crates a workspace package compiles in, as `notices` writes them. */
function crateNotices(
  directory: string,
  root: string,
  artifacts: readonly NoticedArtifact[]
): string | null {
  const artifact = artifacts.find(
    (entry) => realpathSync(join(root, entry.directory)) === directory
  )
  if (artifact === undefined) return null
  const notices = join(directory, artifact.notices)
  if (!existsSync(notices)) throw new Error(`${notices} is missing; run notices first`)
  return readFileSync(notices, 'utf8')
}

/** What a workspace package brings in from others (`workspaceNotices`) and its compiled crates. */
function ownPackageEntry(
  directory: string,
  root: string,
  artifacts: readonly NoticedArtifact[]
): NoticeEntry | null {
  const notices = [workspaceNotices(directory), crateNotices(directory, root, artifacts)]
  const noticeText = notices.filter((text) => text !== null).join('\n\n')
  return noticeText === '' ? null : { ...installedPackageEntry(directory), noticeText }
}

export interface BundledPackagesOptions {
  root: string
  /** Every file the build bundles or embeds, as absolute paths. */
  files: readonly string[]
  /** The compiled crates the build embeds, whose notices it carries. */
  artifacts: readonly NoticedArtifact[]
}

/**
 * A notice for every npm package among `files`, checked against the editor's license allowlist,
 * and for what the workspace's own packages among them bring in from others.
 */
export function packageSections({ root, files, artifacts }: BundledPackagesOptions): string[] {
  const own = new Set(
    [...workspacePackages(root).values()].map((directory) => realpathSync(directory))
  )
  const packages = uniq(files.flatMap((file) => packageOf(file, root) ?? []))
  const entries = packages.flatMap((directory) => {
    if (own.has(directory)) return ownPackageEntry(directory, root, artifacts) ?? []
    return installedPackageEntry(directory)
  })
  const disallowed = entries.filter((entry) => !licenseAllowed(entry))
  if (disallowed.length > 0) {
    throw new Error(`Licenses not allowed: ${disallowed.map(({ name }) => name).join(', ')}`)
  }
  return entries
    .toSorted((a, b) => compareCodeUnits(`${a.name}@${a.version}`, `${b.name}@${b.version}`))
    .map(noticeSection)
}
