import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'

import { NOTICED_ARTIFACTS, type NoticedArtifact } from '#release/notices/artifacts'
import {
  fenced,
  installedPackageEntry,
  licenseAllowed,
  noticeSection,
  readManifest,
  workspacePackages,
  workspaceNotices,
  type NoticeEntry
} from '#release/notices/npm'
import { uniq } from 'es-toolkit'

import { compareCodeUnits } from '@open-pencil/std/strings'
import { DEADLINE_MS } from '@open-pencil/std/timing'

const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.woff', '.woff2'])

/** A font's license beside it, such as `Inter-OFL.txt`, named after the family it covers. */
const FONT_LICENSE = /^(.+)-OFL\.txt$/

/**
 * Bun's license at the release `version`, which a compiled program carries: Bun is MIT, and it
 * lists there the libraries it links, JavaScriptCore under LGPL-2 among them.
 */
export async function fetchBunLicense(version = Bun.version): Promise<string> {
  const url = `https://raw.githubusercontent.com/oven-sh/bun/bun-v${version}/LICENSE.md`
  const response = await fetch(url, { signal: AbortSignal.timeout(DEADLINE_MS.request) })
  if (!response.ok) throw new Error(`Bun's license for ${version}: ${response.status} from ${url}`)
  return response.text()
}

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

/** The licenses beside the fonts among `files`, as sections named after each family. */
function fontSections(files: readonly string[]): string[] {
  const folders = uniq(
    files.filter((file) => FONT_EXTENSIONS.has(extname(file))).map((file) => dirname(file))
  )
  return folders.flatMap((folder) => {
    const licenses = readdirSync(folder)
      .filter((file) => FONT_LICENSE.test(file))
      .sort()
    if (licenses.length === 0) throw new Error(`${folder} holds fonts but no *-OFL.txt license`)
    return licenses.map((file) =>
      [
        `## ${basename(file).replace(FONT_LICENSE, '$1')} font`,
        fenced(readFileSync(join(folder, file), 'utf8'))
      ].join('\n\n')
    )
  })
}

/** Bun's license file as a section, its headings one level down under it. */
function bunSection(license: string, version: string): string {
  return [
    `## Bun ${version}`,
    `[Source](https://github.com/oven-sh/bun/tree/bun-v${version}) · MIT, with the libraries it links under their own licenses`,
    "OpenPencil's own code is open source under the MIT license at https://github.com/open-pencil/open-pencil, and the CLI is also published on npm unbundled as `@open-pencil/cli`, so it can be built and run with a Bun relinked against a modified JavaScriptCore as Bun describes below.",
    license.trim().replace(/^#/gm, '##')
  ].join('\n\n')
}

export interface ProgramNoticesOptions {
  root: string
  /** Every file the program bundles or embeds, as absolute paths. */
  files: readonly string[]
  /** Bun's `LICENSE.md` at `bunVersion` (`fetchBunLicense`). */
  bunLicense: string
  bunVersion?: string
  artifacts?: readonly NoticedArtifact[]
}

/**
 * The third-party notices of a compiled program: the Bun runtime it carries, every npm package it
 * bundles, checked against the editor's license allowlist, the forks' and compiled crates'
 * notices of the workspace packages it bundles, and the licenses of its fonts.
 */
export function programNotices({
  root,
  files,
  bunLicense,
  bunVersion = Bun.version,
  artifacts = NOTICED_ARTIFACTS
}: ProgramNoticesOptions): string {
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
  return `${[
    '# Third-party notices',
    'This program is the OpenPencil CLI compiled with Bun. It carries the Bun runtime, and bundles the npm packages and fonts below, each at the version listed and under the license it is listed with.',
    bunSection(bunLicense, bunVersion),
    ...entries
      .toSorted((a, b) => compareCodeUnits(`${a.name}@${a.version}`, `${b.name}@${b.version}`))
      .map(noticeSection),
    ...fontSections(files)
  ].join('\n\n')}\n`
}
