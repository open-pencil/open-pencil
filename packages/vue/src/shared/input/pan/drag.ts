import { tryOnScopeDispose } from '@vueuse/core'

import type { Editor } from '@open-pencil/core'

import { useNavigationSettle } from '#vue/shared/input/navigation-settle'
import type { DragState } from '#vue/shared/input/types'

export function startPanDrag(event: MouseEvent, setDrag: (d: DragState) => void, editor: Editor) {
  setDrag({
    type: 'pan',
    startScreenX: event.clientX,
    startScreenY: event.clientY,
    startPanX: editor.state.panX,
    startPanY: editor.state.panY
  })
}

/**
 * A Hand, Space, or middle-button drag navigates as a wheel pan does: it renders tiles under the
 * moving budget, drops those queued for the view it left, and settles to idle after release.
 */
export function usePanDragNavigation(editor: Editor) {
  const { navigate, scheduleSettle } = useNavigationSettle(editor)
  let navigating = false
  // Navigation settling disposes with this scope; a drag cancelled afterwards must not settle anew.
  let disposed = false
  tryOnScopeDispose(() => {
    disposed = true
  })

  return {
    move() {
      navigating = true
      navigate('pan', performance.now())
    },
    end() {
      if (!navigating || disposed) return
      navigating = false
      scheduleSettle()
    }
  }
}
