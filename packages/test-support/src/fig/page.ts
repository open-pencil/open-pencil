import { guid } from '#test-support/fig/guid'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

/** Where a record sits: under the layer `parent` names, at `position` among its siblings. */
export function childOf(parent: number, position: string) {
  return { parentIndex: { guid: guid(parent), position } }
}

export interface PageRecordOptions {
  /** The document's local ID. */
  document?: number
  /** The page's local ID. */
  page?: number
  /** The local ID of an internal page after the page, when the file has one. */
  internal?: number
  /** The session of every record's GUID. */
  sessionID?: number
  /** The page's name. */
  name?: string
  /** Fields every record carries, such as its phase. */
  fields?: Partial<NodeChange>
}

/** A document (0) and its one page (1), which a test's records go under, unless `options` say otherwise. */
export function pageRecords({
  document = 0,
  page = 1,
  internal,
  sessionID = 1,
  name,
  fields
}: PageRecordOptions = {}): NodeChange[] {
  const canvas = (localID: number, position: string): NodeChange => ({
    guid: guid(localID, sessionID),
    type: 'CANVAS',
    parentIndex: { guid: guid(document, sessionID), position },
    ...fields
  })
  const records: NodeChange[] = [
    { guid: guid(document, sessionID), type: 'DOCUMENT', ...fields },
    { ...canvas(page, '!'), ...(name === undefined ? {} : { name }) }
  ]
  if (internal !== undefined) records.push({ ...canvas(internal, '"'), internalOnly: true })
  return records
}
