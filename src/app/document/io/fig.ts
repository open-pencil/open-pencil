import { uniq } from 'es-toolkit/array'

import { readerDiagnostics, readFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { isUnsupportedVariableValue } from '@open-pencil/scene-graph/variables'

import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/**
 * Reads a `.fig` with every page left to load: the page a document opens on, its first or the one
 * it was left on, loads as it is shown, so no other page costs memory or time first.
 */
export async function readFigDocument(file: File, signal?: AbortSignal) {
  const graph = await readFigFile(file, {
    populate: 'none',
    signal
  })
  warnUnsupportedVariableExpressions(graph)
  warnUnsupportedVariableOverrides(graph)
  return graph
}

/** Names the variables whose expressions OpenPencil cannot evaluate, which draw as saved. */
function warnUnsupportedVariableExpressions(graph: SceneGraph) {
  const names = graph
    .getLiveVariables()
    .filter((variable) => Object.values(variable.valuesByMode).some(isUnsupportedVariableValue))
    .map((variable) => variable.name)
  if (names.length === 0) return
  toast.warning(
    notificationMessages.get().unsupportedVariableExpressions({ names: names.join(', ') })
  )
}

/** Names the extended collections whose own values are not read, so their library's show. */
function warnUnsupportedVariableOverrides(graph: SceneGraph) {
  const collectionIds = readerDiagnostics(graph).flatMap((entry) =>
    entry.kind === 'variable-override' ? [entry.diagnostic.collectionId] : []
  )
  const names = uniq(collectionIds).flatMap((id) => {
    const collection = graph.variableCollections.get(id)
    return collection && !collection.deleted ? [collection.name] : []
  })
  if (names.length === 0) return
  // Stays until dismissed: the document shows other colors and fonts than it does in Figma.
  toast.warning(
    notificationMessages.get().unsupportedVariableOverrides({ names: names.join(', ') }),
    undefined,
    { sticky: true }
  )
}
