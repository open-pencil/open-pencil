import { isAbsolute } from 'node:path'

import { packageSections } from '#release/notices/bundled'
import { NOTICES } from '#release/notices/npm'
import type { TsdownPlugin } from 'tsdown'

/**
 * Writes `THIRD-PARTY-NOTICES.md` beside a package's build with the license of every npm package
 * it bundles, and fails the build on a license outside the allowlist. The WebAssembly of our own
 * packages stays in them, with its crates' notices.
 */
export function bundledNotices(root: string): TsdownPlugin {
  return {
    name: 'open-pencil-bundled-notices',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle)
        .flatMap((output) => (output.type === 'chunk' ? output.moduleIds : []))
        .map((id) => id.split('?', 1)[0])
        .filter((id) => isAbsolute(id))
      this.emitFile({
        type: 'asset',
        fileName: NOTICES,
        source: `${[
          '# Third-party notices',
          'These programs bundle the npm packages below, each at the version listed and under the license it is listed with.',
          ...packageSections({ root, files, artifacts: [] })
        ].join('\n\n')}\n`
      })
    }
  }
}
