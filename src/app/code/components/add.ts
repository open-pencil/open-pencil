import { codeComponentName, projectCodeComponent } from '@open-pencil/scene-graph/code-components'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { errorMessage } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { placeProjectComponents, type OfferedComponent } from '@/app/code/components/place'
import type { EditorStore } from '@/app/editor/session'
import { toast } from '@/app/shell/ui'

function nameOf({ module, export: name }: OfferedComponent): string {
  const component = projectCodeComponent(module, {}, name)
  return component ? codeComponentName(component) : module
}

/**
 * Places a project's components as the Assets panel does and reports those that did not render:
 * one with why, several by their names. Dropped at `point` they land there, and without it in
 * the view.
 */
export async function addProjectComponents(
  editor: EditorStore,
  components: readonly OfferedComponent[],
  point?: Vector
): Promise<void> {
  const view = editor.viewportCanvasCenter()
  const at = point ?? editor.screenToCanvas(view.x, view.y)
  try {
    const { failed } = await placeProjectComponents(editor, components, at, {
      dropped: point !== undefined
    })
    if (failed.length === 0) return
    const names = failed.map(({ component }) => nameOf(component)).join(', ')
    const message = messageStores['panels/libraries/project-components']
      .get()
      .placeFailed({ names })
    toast.error(failed.length === 1 ? `${message}. ${errorMessage(failed[0].error)}` : message)
  } catch (error) {
    toast.error(errorMessage(error))
  }
}
