import { NIGHTLY_TAG, nightlyVersion } from '#release/version'
import * as v from 'valibot'

import { CommandError, readPublicPackages } from '@open-pencil/package-artifacts-tools'

import { commitSchema } from '../native/context.ts'
import { isVersionPublished } from '../workflow.ts'

export interface NightlyPlan {
  /** Master's commit, which tonight's nightly builds. */
  source: string
  version: string
  /** Master has not moved since the last nightly, so there is nothing new to build. */
  skip: boolean
}

export interface NightlySources {
  /** Master as the plan's checkout fetched it. */
  master: () => Promise<string>
  /**
   * The commit the last fully published nightly built, from its release manifest, which publishing
   * uploads last; nothing before the first one or after one that failed partway.
   */
  lastNightly: () => Promise<string | undefined>
  /** The version the nightly release names, or nothing before the first one. */
  lastVersion: () => Promise<string | undefined>
  /** Master's version, from its root `package.json`. */
  masterVersion: (commit: string) => Promise<string>
  /**
   * Whether any public package of `commit` has `version` on npm, as a nightly that stopped partway
   * leaves it.
   */
  onNpm: (commit: string, version: string) => Promise<boolean>
}

/** Tonight's nightly: master's commit, its version, and whether it is the last one again. */
export async function planNightly(sources: NightlySources, now: Date): Promise<NightlyPlan> {
  const source = v.parse(commitSchema, await sources.master())
  const skip = (await sources.lastNightly()) === source
  const masterVersion = await sources.masterVersion(source)
  let version = nightlyVersion(masterVersion, now, await sources.lastVersion())
  if (skip) return { source, version, skip }
  // A nightly that stopped partway leaves its version on npm, maybe built from an older commit,
  // and npm never takes a version twice; the next number publishes a whole set of this one.
  while (await sources.onNpm(source, version)) version = nightlyVersion(masterVersion, now, version)
  return { source, version, skip }
}

const manifestSchema = v.pipe(v.string(), v.parseJson(), v.object({ version: v.string() }))

/** The release manifest the nightly release carries once published. */
export const NIGHTLY_MANIFEST = 'release-manifest.json'
const publishedSchema = v.pipe(v.string(), v.parseJson(), v.object({ sourceCommit: commitSchema }))

/** GitHub answered that there is no nightly release, or no manifest on it, yet. */
function isMissing(error: unknown): boolean {
  return (
    error instanceof CommandError &&
    /release not found|no assets match/i.test(`${error.stderr}${error.stdout}`)
  )
}

/**
 * The plan's sources in a checkout with master's history and tags, as the plan job's is; `root` is
 * where npm runs. The packages asked about are the built commit's, which can list packages that a
 * checkout of an older workflow does not.
 */
export function checkoutSources(
  git: (...args: string[]) => Promise<string>,
  github: (args: string[]) => Promise<string>,
  repository: string,
  root: string
): NightlySources {
  return {
    master: () => git('rev-parse', '--verify', 'origin/master^{commit}'),
    async lastNightly() {
      try {
        const manifest = await github([
          'release',
          'download',
          NIGHTLY_TAG,
          '--repo',
          repository,
          '--pattern',
          NIGHTLY_MANIFEST,
          '--output',
          '-'
        ])
        return v.parse(publishedSchema, manifest).sourceCommit
      } catch (error) {
        if (isMissing(error)) return undefined
        throw error
      }
    },
    async lastVersion() {
      try {
        // The nightly release is titled with its version.
        const title = await github([
          'release',
          'view',
          NIGHTLY_TAG,
          '--repo',
          repository,
          '--json',
          'name',
          '--jq',
          '.name'
        ])
        return title.trim() || undefined
      } catch (error) {
        // Only a missing release means none yet; any other failure must not reuse a version.
        if (isMissing(error)) return undefined
        throw error
      }
    },
    async masterVersion(commit) {
      return v.parse(manifestSchema, await git('show', `${commit}:package.json`)).version
    },
    async onNpm(commit, version) {
      const packages = await readPublicPackages((path) => git('show', `${commit}:${path}`))
      const found = await Promise.all(
        packages.map(({ manifest }) => isVersionPublished(manifest.name, version, root))
      )
      return found.includes(true)
    }
  }
}
