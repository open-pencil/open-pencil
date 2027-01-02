import { parseFigFile, readFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { isUnsupportedVariableValue } from '@open-pencil/scene-graph/variables'

import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/**
 * Reads a `.fig` with every page left to load: the page a document opens on, its first or the one
 * it was left on, loads as it is shown, so no other page costs memory or time first.
 */
export async function readFigDocument(file: File | Uint8Array, signal?: AbortSignal) {
  const options = { populate: 'none', signal } as const
  const graph =
    file instanceof Uint8Array
      ? await parseFigFile(file, options)
      : await readFigFile(file, options)
  warnUnsupportedVariableExpressions(graph)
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
