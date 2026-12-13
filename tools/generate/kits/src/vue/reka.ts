import { join } from 'node:path'

import type { Plugin } from 'vite'

import { MARK_ATTRIBUTES, rekaPartMarks } from '../served/parts'
import { servedModule } from '../served/primitives'

/** The module the app's components import Reka UI from. */
const REKA = 'reka-ui'
const MARKED = '\0marked-reka'

/**
 * Serves the kit a `reka-ui` whose parts mark themselves with the element they are, as
 * `radix.ts` serves React kits a marked Radix, and whose portals draw an open overlay where the
 * page writes it. Only the served module imports the real one.
 */
export function markedRekaPlugin(): Plugin {
  const parts = rekaPartMarks()
  return {
    name: 'open-pencil:marked-reka',
    enforce: 'pre',
    resolveId(id, importer) {
      return id === REKA && importer !== MARKED ? MARKED : undefined
    },
    async load(id) {
      if (id !== MARKED) return undefined
      const resolved = await this.resolve(REKA, MARKED)
      if (!resolved) throw new Error(`The kit has no ${REKA}`)
      const reka: Record<string, unknown> = await import(resolved.id)
      const served = Object.keys(reka).filter(
        (name) =>
          (name.endsWith('Portal') && name !== 'Portal') ||
          name.endsWith('Overlay') ||
          Object.entries(parts).some(([namespace, roots]) =>
            Object.keys(roots).some((part) => `${namespace}${part}` === name)
          )
      )
      return servedModule({
        module: REKA,
        marker: join(import.meta.dir, 'mark.ts'),
        mark: 'markReka',
        parts,
        marks: MARK_ATTRIBUTES,
        exports: served
      })
    }
  }
}
