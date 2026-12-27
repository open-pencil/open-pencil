import { existsSync, readdirSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import satisfies from 'spdx-satisfies'
import * as v from 'valibot'

import { maxOf } from '@open-pencil/std/arrays'

/**
 * The licenses a bundled npm package may carry, in the editor and in the compiled CLI. EPL-2.0
 * and MPL-2.0 are file-level copyleft, met by notices that name each package's source; CC0-1.0
 * dedicates a work to the public domain.
 */
const ALLOWED_LICENSES = [
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'EPL-2.0',
  'ISC',
  'MIT',
  'MPL-2.0',
  'Zlib'
]

/** The license taken where a package's own field is not an expression SPDX can read. */
const LICENSE_CHOICES: Partial<Record<string, string>> = {
  // `MIT OR SEE LICENSE IN FEEL-FREE.md`
  rgbcolor: 'MIT'
}

export const NOTICES = 'THIRD-PARTY-NOTICES.md'

/** A bundled package's notice: what it is, its license, and the texts it ships them in. */
export interface NoticeEntry {
  name: string | null
  version: string | null
  license: string | null
  licenseText: string | null
  noticeText: string | null
}

/** Whether a package's license, or the one chosen for it, is allowed. */
export function licenseAllowed({ name, license }: Pick<NoticeEntry, 'name' | 'license'>) {
  const expression = (name && LICENSE_CHOICES[name]) ?? license
  try {
    return expression !== null && satisfies(expression, ALLOWED_LICENSES)
  } catch {
    return false
  }
}

const manifestSchema = v.object({
  name: v.optional(v.string()),
  version: v.optional(v.string()),
  license: v.optional(v.string()),
  dependencies: v.optional(v.record(v.string(), v.string())),
  workspaces: v.optional(v.array(v.string()))
})

export function readManifest(directory: string) {
  const text = readFileSync(join(directory, 'package.json'), 'utf8')
  return v.parse(v.pipe(v.string(), v.parseJson(), manifestSchema), text)
}

/** The workspace's own packages by name, with their directories. */
export function workspacePackages(root: string): Map<string, string> {
  const directories = readManifest(root).workspaces ?? []
  return new Map(
    directories.flatMap((directory) => {
      const { name } = readManifest(join(root, directory))
      return name ? [[name, join(root, directory)] as const] : []
    })
  )
}

/** The notice a workspace package keeps for code it adapted from others, such as Kiwi's runtime. */
const NOTICE_FILE = 'NOTICE'

/**
 * What a workspace package brings in from others. A package built from one of OpenPencil's forks,
 * such as CanvasKit or Taffy, takes the notices of the fork's release it pins in `release.json`,
 * which carries the licenses of what it compiled in; another takes its own `NOTICE`. Null for code
 * that is all the workspace's own.
 */
export function workspaceNotices(directory: string): string | null {
  if (existsSync(join(directory, 'release.json'))) {
    const notices = join(directory, 'dist', NOTICES)
    if (!existsSync(notices)) throw new Error(`${notices} is missing; run bun install`)
    return readFileSync(notices, 'utf8')
  }
  const notice = join(directory, NOTICE_FILE)
  return existsSync(notice) ? readFileSync(notice, 'utf8') : null
}

/**
 * The texts of the entries in `directory` whose names match `pattern`, in name order, so the result
 * does not depend on the order the file system lists them in. A matching folder, such as the
 * `LICENSES` some packages keep beside their `LICENSE`, gives the files inside it. Links are
 * skipped, so no text comes from outside the package.
 */
function matchingTexts(directory: string, pattern: RegExp): string | null {
  const files = (folder: string, names: string[]) =>
    names.toSorted().flatMap((name): string[] => {
      const path = join(folder, name)
      const stats = lstatSync(path)
      if (stats.isFile()) return [path]
      return stats.isDirectory() && folder === directory ? files(path, readdirSync(path)) : []
    })
  const matches = files(
    directory,
    readdirSync(directory).filter((name) => pattern.test(name))
  )
  return matches.length > 0
    ? matches.map((file) => readFileSync(file, 'utf8').trimEnd()).join('\n\n')
    : null
}

/** An installed package's notice, from its manifest and the license and notice files beside it. */
export function installedPackageEntry(directory: string, name?: string): NoticeEntry {
  const manifest = readManifest(directory)
  const text = (pattern: RegExp) => matchingTexts(directory, pattern)
  return {
    name: name ?? manifest.name ?? null,
    version: manifest.version ?? null,
    license: manifest.license ?? null,
    licenseText: text(/^licen[cs]e/i),
    noticeText: text(/^notice/i)
  }
}

/** `text` in a fence no run of backticks inside it can close. */
export function fenced(text: string): string {
  const longest = maxOf([2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length)])
  const fence = '`'.repeat(longest + 1)
  return `${fence}text\n${text.trimEnd()}\n${fence}`
}

/** A package's section of the notices, with its npm page, license, and texts. */
export function noticeSection(entry: NoticeEntry): string {
  const { name, version, license, licenseText, noticeText } = entry
  const texts = [licenseText, noticeText].filter((text): text is string => Boolean(text))
  return [
    `## ${name} ${version}`,
    `[npm](https://www.npmjs.com/package/${name}/v/${version}) · ${license ?? 'no license field'}`,
    ...(texts.length > 0 ? texts.map(fenced) : ['The package carries no license file.'])
  ].join('\n\n')
}
