import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import license from 'rollup-plugin-license'
import type { Plugin, PluginOption } from 'vite'

import {
  installedPackageEntry,
  licenseAllowed,
  NOTICES,
  noticeSection,
  readManifest,
  workspaceNotices,
  workspacePackages,
  type NoticeEntry
} from '@open-pencil/release-packages-tools/notices'
import { compareCodeUnits } from '@open-pencil/std/strings'

/** The directory a package resolves to from `from`, by Node's lookup through `node_modules`. */
function packageDirectory(name: string, from: string): string {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name)
    // Its real path, from which its own dependencies resolve, as a symlinked install links them.
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dirname(directory) === directory) throw new Error(`Cannot find ${name} from ${from}`)
  }
}

/**
 * The Workbox packages the service worker ships, by the `workbox:<package>:<version>` mark each
 * one's code sets, which no module graph of the page's build shows: vite-plugin-pwa writes the
 * worker afterwards with workbox-build.
 */
function serviceWorkerPackages(outDir: string): NoticeEntry[] {
  const scripts = readdirSync(outDir).filter((file) => /^(sw|workbox-[\w-]+)\.js$/.test(file))
  const names = new Set(
    scripts.flatMap((file) =>
      [...readFileSync(join(outDir, file), 'utf8').matchAll(/workbox:([a-z-]+):\d/g)].map(
        ([, name]) => `workbox-${name}`
      )
    )
  )
  // The packages as installed for workbox-build, which bundles them; Workbox's marks carry a
  // version string that can lag the package's own.
  const pwa = packageDirectory('vite-plugin-pwa', dirname(fileURLToPath(import.meta.url)))
  const build = packageDirectory('workbox-build', pwa)
  // Each marked package and what it brings along outside Workbox, such as idb under
  // workbox-expiration; the marked packages' Workbox dependencies are marked themselves.
  const directories = new Map<string, string>()
  const add = (name: string, from: string) => {
    const directory = packageDirectory(name, from)
    if (directories.has(directory)) return
    directories.set(directory, name)
    for (const dependency of Object.keys(readManifest(directory).dependencies ?? {})) {
      if (!dependency.startsWith('workbox-')) add(dependency, directory)
    }
  }
  for (const name of names) add(name, build)
  return [...directories]
    .map(([directory, name]) => installedPackageEntry(directory, name))
    .toSorted((a, b) => compareCodeUnits(`${a.name}@${a.version}`, `${b.name}@${b.version}`))
}

/**
 * Writes `THIRD-PARTY-NOTICES.md` into `outDir` with the license of every npm package the build
 * bundles, the service worker's Workbox packages included, which the licenses ask a redistributed
 * bundle to carry, and fails the build on a license outside the allowlist the compiled CLI shares
 * (`licenseAllowed`). The workspace's own packages are left out, apart from the
 * builds of OpenPencil's forks, which carry their forks' notices.
 */
export function thirdPartyNoticesPlugin(root: string, outDir: string): PluginOption[] {
  const own = workspacePackages(root)
  const serviceWorker: Plugin = {
    name: 'open-pencil-service-worker-notices',
    apply: 'build',
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        const notices = resolve(outDir, NOTICES)
        if (!existsSync(notices)) return
        const packages = serviceWorkerPackages(outDir)
        const disallowed = packages.filter((entry) => !licenseAllowed(entry))
        if (disallowed.length > 0) {
          throw new Error(`Service worker licenses not allowed: ${disallowed.map((e) => e.name)}`)
        }
        appendFileSync(notices, packages.map((entry) => `\n\n${noticeSection(entry)}`).join(''))
      }
    }
  }
  const page = license({
    thirdParty: {
      includePrivate: false,
      // Each version bundled, since versions of one package may differ in license or notices.
      multipleVersions: true,
      allow: { test: licenseAllowed, failOnViolation: true, failOnUnlicensed: false },
      output: {
        file: resolve(outDir, NOTICES),
        template: (dependencies) =>
          [
            '# Third-party notices',
            'This app bundles the npm packages below, each at the version listed and under the license it is listed with.',
            ...dependencies
              .flatMap((dependency) => {
                const directory = own.get(dependency.name ?? '')
                if (directory === undefined) return [dependency]
                // A fork's build or code adapted from others, under its license and its notices.
                const noticeText = workspaceNotices(directory)
                return noticeText === null ? [] : [{ ...dependency, noticeText }]
              })
              .toSorted((a, b) =>
                compareCodeUnits(`${a.name}@${a.version}`, `${b.name}@${b.version}`)
              )
              .map(noticeSection)
          ].join('\n\n')
      }
    }
  }) as Plugin
  return [page, serviceWorker]
}
