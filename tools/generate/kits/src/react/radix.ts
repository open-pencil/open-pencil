import { join } from 'node:path'

import type { Plugin } from 'vite'

import { REKA_ELEMENTS, type RekaRole } from '@open-pencil/design-jsx'
import { COMPONENT_ATTRIBUTES } from '@open-pencil/dom-css/scene-graph'

import { REVEALED } from '../kit'
import type { MarkAttributes, PartMark } from './mark'

/**
 * How a Reka element's Radix part is marked: a root, or a part its control shows and hides, as
 * preview reveals a collapsible's content and the chosen tab's panel.
 */
function partMark(role: RekaRole): PartMark {
  return {
    isRoot: role.role === 'root',
    reveals:
      (role.role === 'part' && role.part === 'content') ||
      (role.role === 'repeat' && role.container === 'panels')
  }
}

/** Whether a Radix export is a namespace of parts that has `part`, as an overlay's has `Portal`. */
function isNamespace(value: unknown, part: string): boolean {
  return typeof value === 'object' && value !== null && part in value
}

/** The module kits import Radix from, as shadcn/ui's components do. */
const RADIX = 'radix-ui'
const MARKED = '\0marked-radix'

/**
 * Serves kits a `radix-ui` whose parts mark themselves with the Reka UI element they are, as
 * Design JSX names them, so a page rendered from a kit's own components says which control each
 * is, and whose portals draw an open overlay where the page writes it, in the markup the page
 * renders, rather than at the end of the document. Only the served module imports the real one.
 */
export function markedRadixPlugin(): Plugin {
  const parts = Object.fromEntries(
    Object.entries(REKA_ELEMENTS).map(([name, roles]) => [
      name,
      Object.fromEntries(Object.entries(roles).map(([part, role]) => [part, partMark(role)]))
    ])
  )
  const marks: MarkAttributes = {
    reka: COMPONENT_ATTRIBUTES.reka,
    behaviour: COMPONENT_ATTRIBUTES.behaviour,
    revealed: REVEALED
  }
  return {
    name: 'open-pencil:marked-radix',
    enforce: 'pre',
    resolveId(id, importer) {
      return id === RADIX && importer !== MARKED ? MARKED : undefined
    },
    async load(id) {
      if (id !== MARKED) return undefined
      const resolved = await this.resolve(RADIX, MARKED)
      if (!resolved) throw new Error(`The kit has no ${RADIX}`)
      const radix: Record<string, unknown> = await import(resolved.id)
      const served = Object.keys(radix).filter(
        (name) => name in parts || isNamespace(radix[name], 'Portal')
      )
      return [
        `import * as Radix from '${RADIX}'`,
        `import { markRadix } from ${JSON.stringify(join(import.meta.dir, 'mark.ts'))}`,
        `const marked = markRadix(Radix, ${JSON.stringify(parts)}, ${JSON.stringify(marks)})`,
        `export * from '${RADIX}'`,
        ...served.map((name) => `export const ${name} = marked.${name} ?? Radix.${name}`)
      ].join('\n')
    }
  }
}
