import { mergePluginData, type KiwiNodeChange } from '@open-pencil/fig/node-change'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  isPluginDataEntry,
  readPluginData,
  OPEN_PENCIL_PLUGIN_DATA,
  withoutPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'
import type { GUID } from '@open-pencil/scene-graph/primitives'

const { comments, documentId, enabledLibraries } = OPEN_PENCIL_PLUGIN_DATA

/**
 * The DOCUMENT record's plugin data: the root's own, the libraries it enables, and its id. With
 * `withoutComments` the root's comments stay out, for a server that keeps them itself.
 */
export function applyDocumentPluginData(
  documentNodeChange: KiwiNodeChange,
  graph: SceneGraph,
  pageGuids: ReadonlyMap<string, GUID>,
  options: { withoutComments?: boolean } = {}
): void {
  let own = graph.getNode(graph.rootId)?.pluginData ?? []
  const field = OPEN_PENCIL_PLUGIN_DATA.pageFolders
  const tree = readPluginData(own, field)
  if (tree) {
    // A page imported from another format may get its first numeric GUID here.
    own = withPluginData(
      own,
      field,
      tree.flatMap((item) => {
        if (item.name !== undefined) return [item]
        const guid = pageGuids.get(item.id)
        return guid ? [{ ...item, id: guidToString(guid) }] : []
      })
    )
  }
  const rootPluginData = options.withoutComments ? withoutPluginData(own, [comments]) : own
  const bindings = [...graph.enabledLibraries.values()]
  // With no libraries enabled, the entry the document was opened with is kept as it was.
  const opened = rootPluginData.find((entry) => isPluginDataEntry(entry, enabledLibraries))
  const withLibraries =
    bindings.length > 0
      ? withPluginData(rootPluginData, enabledLibraries, bindings)
      : [...withoutPluginData(rootPluginData, [enabledLibraries]), ...(opened ? [opened] : [])]
  documentNodeChange.pluginData = mergePluginData(
    withPluginData(withLibraries, documentId, graph.rootId)
  )
}
