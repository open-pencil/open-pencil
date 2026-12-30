import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { generateId, SceneGraph } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'

import { readNodeChangePluginData } from '../node-change/plugin-data'

interface ImportedIds {
  nextImportedId: number
  /** Every GUID the archive's records keep, on pages loaded or not. */
  recordIds: ReadonlySet<string>
}

/**
 * The next id the import mints for a layer with no record of its own, such as a copy inside an
 * instance. It skips every GUID the archive's records keep, so a page loaded later still finds
 * its layers' GUIDs free.
 */
export function mintImportedId(state: ImportedIds): string {
  let id: string
  do id = `0:${state.nextImportedId++}`
  while (state.recordIds.has(id))
  return id
}

/**
 * A graph whose root takes the document record's GUID and whose first page an imported id, and
 * every later entity the production allocator's. The graph keeps its generator for life, and a
 * closure keeps every variable its scope shares with other closures, so the generator lives
 * here, away from the archive reader.
 */
export function createImportedGraph(
  rootId: string | undefined,
  recordIds: ReadonlySet<string>
): { graph: SceneGraph; nextImportedId: number } {
  let initializing = true
  let root = rootId
  const counter = { nextImportedId: 1, recordIds }
  const graph = new SceneGraph(() => {
    if (!initializing) return generateId()
    const id = root ?? mintImportedId(counter)
    root = undefined
    return id
  })
  initializing = false
  return { graph, nextImportedId: counter.nextImportedId }
}

/**
 * The root's id: the one OpenPencil saved it under, or else the document record's GUID, which
 * Figma always saves as `0:0`.
 */
export function documentRootId(
  document: NodeChange,
  recordIds: ReadonlySet<string>
): string | undefined {
  const saved = readNodeChangePluginData(document, OPEN_PENCIL_PLUGIN_DATA.documentId)
  if (saved && !recordIds.has(saved)) return saved
  return document.guid && guidToString(document.guid)
}
