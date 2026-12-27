import { guid } from '#test-support/fig/guid'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

/** Where a record sits: under the layer `parent` names, at `position` among its siblings. */
export function childOf(parent: number, position: string) {
  return { parentIndex: { guid: guid(parent), position } }
}

/** A document (0) and its one page (1), which a test's records go under. */
export function pageRecords(): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', ...childOf(0, '!') }
  ]
}
