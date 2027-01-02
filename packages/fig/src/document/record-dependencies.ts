import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import {
  changeToDependencies,
  componentDependencies,
  patternSourceDependencies,
  slotContentDependencies
} from './component/dependencies'
import type { ResourceResolver } from './resource-reference'
import { shaderDependencies } from './shaders/definitions'
import { styleDependencies } from './style-dependencies'

export interface RecordDependencies {
  components: ReadonlySet<string>
  slotContent: ReadonlySet<string>
  /** The styles, shader definitions, pattern sources and "Change to" variants the archive has. */
  others: ReadonlyArray<Iterable<string>>
}

/**
 * Every record reading this one brings along besides its children. Page reads walk it, and so
 * does the note of what each page needs, so neither follows a reference the other does not.
 */
export function recordDependencies(
  record: NodeChange,
  sources: ReadonlyMap<string, NodeChange>,
  resolveReference: ResourceResolver,
  reportExternalPreferred: (key: string) => void
): RecordDependencies {
  return {
    components: componentDependencies(record, resolveReference, reportExternalPreferred),
    slotContent: slotContentDependencies(record),
    others: [
      styleDependencies(record, resolveReference, sources),
      shaderDependencies(record, resolveReference, sources),
      [...patternSourceDependencies(record)].filter((source) => sources.has(source)),
      // A variant an interaction changes to is used too, and it may be the only sign of it in a
      // library copy. Figma drops a link's target from the file at times, which leaves the link.
      [...changeToDependencies(record)].filter((target) => sources.get(target)?.type === 'SYMBOL')
    ]
  }
}
