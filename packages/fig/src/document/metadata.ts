import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { FigFileKind } from '@open-pencil/kiwi/fig/container'
import type { DocumentKind, SceneGraph } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData } from '@open-pencil/scene-graph/plugin-data'

import { readNodeChangePluginData } from '../node-change/plugin-data'

export function applyDocumentMetadata(graph: SceneGraph, document: NodeChange | undefined): void {
  const root = graph.getNode(graph.rootId)
  if (!root || !document) return
  root.source.format = 'fig'
  root.pluginData =
    document.pluginData?.map((entry) => ({
      pluginId: entry.pluginID,
      key: entry.key,
      value: entry.value
    })) ?? []
  root.source.fig.rawNodeFields = {
    ...root.source.fig.rawNodeFields,
    strokeJoin: document.strokeJoin,
    strokeWeight: document.strokeWeight
  }
  graph.documentColorSpace = document.documentColorProfile === 'DISPLAY_P3' ? 'display-p3' : 'srgb'
  const bindings = readNodeChangePluginData(document, OPEN_PENCIL_PLUGIN_DATA.enabledLibraries)
  for (const binding of bindings ?? []) graph.enabledLibraries.set(binding.libraryId, binding)
}

/**
 * A document's kind: its archive's, or one Figma has no header for, such as pixel art, which the
 * DOCUMENT record marks.
 */
export function documentKindOf(graph: SceneGraph, archiveKind: FigFileKind): DocumentKind {
  const root = graph.getNode(graph.rootId)
  return readPluginData(root?.pluginData, OPEN_PENCIL_PLUGIN_DATA.documentKind) ?? archiveKind
}
