import { mergePluginData, type KiwiNodeChange } from '@open-pencil/fig/node-change'
import type { FigFileKind } from '@open-pencil/kiwi/fig/container'
import type { DocumentKind, SceneGraph } from '@open-pencil/scene-graph'
import {
  isPluginDataEntry,
  OPEN_PENCIL_PLUGIN_DATA,
  withoutPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

const { comments, documentId, documentKind, enabledLibraries } = OPEN_PENCIL_PLUGIN_DATA

/**
 * The Figma kind a document's archive is written as. Pixel art has none: its archive is a design's,
 * which its DOCUMENT record marks as pixel art.
 */
export function figArchiveKind(kind: DocumentKind): FigFileKind {
  return kind === 'pixel' ? 'design' : kind
}

/**
 * The DOCUMENT record's plugin data: the root's own, the libraries it enables, its id, and its kind
 * when Figma has no header for it. With `withoutComments` the root's comments stay out, for a
 * server that keeps them itself.
 */
export function applyDocumentPluginData(
  documentNodeChange: KiwiNodeChange,
  graph: SceneGraph,
  options: { withoutComments?: boolean } = {}
): void {
  const own = graph.getNode(graph.rootId)?.pluginData ?? []
  const rootPluginData = options.withoutComments ? withoutPluginData(own, [comments]) : own
  const bindings = [...graph.enabledLibraries.values()]
  // With no libraries enabled, the entry the document was opened with is kept as it was.
  const opened = rootPluginData.find((entry) => isPluginDataEntry(entry, enabledLibraries))
  const withLibraries =
    bindings.length > 0
      ? withPluginData(rootPluginData, enabledLibraries, bindings)
      : [...withoutPluginData(rootPluginData, [enabledLibraries]), ...(opened ? [opened] : [])]
  const kind = graph.documentKind === 'pixel' ? 'pixel' : undefined
  documentNodeChange.pluginData = mergePluginData(
    withPluginData(withPluginData(withLibraries, documentId, graph.rootId), documentKind, kind)
  )
}
