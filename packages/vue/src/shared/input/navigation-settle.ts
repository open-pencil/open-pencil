import { tryOnScopeDispose } from '@vueuse/core'
import { onScopeDispose } from 'vue'

import type { Editor } from '@open-pencil/core'

const NAVIGATION_SETTLE_DELAY_MS = 120

interface PendingSettle {
  timer: ReturnType<typeof setTimeout> | null
}

const pendingSettles = new WeakMap<Editor, PendingSettle>()

function pendingSettleOf(editor: Editor): PendingSettle {
  const existing = pendingSettles.get(editor)
  if (existing) {
    return existing
  }
  const created: PendingSettle = { timer: null }
  pendingSettles.set(editor, created)
  return created
}

export function useNavigationSettle(editor: Editor) {
  const pending = pendingSettleOf(editor)
  let gestureInProgress = false

  function cancelPendingSettle() {
    if (pending.timer !== null) {
      clearTimeout(pending.timer)
      pending.timer = null
    }
  }

  function becomeIdle() {
    pending.timer = null
    editor.setNavigationPhase('idle')
    editor.requestRepaint()
  }

  function navigate(phase: 'pan' | 'zoom', inputAt: number) {
    cancelPendingSettle()
    gestureInProgress = true
    editor.setNavigationPhase(phase, inputAt)
  }

  function scheduleSettle() {
    cancelPendingSettle()
    gestureInProgress = false
    editor.setNavigationPhase('settling')
    pending.timer = setTimeout(becomeIdle, NAVIGATION_SETTLE_DELAY_MS)
  }

  onScopeDispose(() => {
    if (gestureInProgress || pending.timer !== null) {
      cancelPendingSettle()
      becomeIdle()
    }
  })

  return { navigate, scheduleSettle }
}

/**
 * A continuous pointer drag that moves the view (`pan` or `zoom`): it renders tiles under the
 * moving budget, drops those queued for the view it left, and settles to idle after release.
 */
export function useDragNavigation(editor: Editor, phase: 'pan' | 'zoom') {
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
      navigate(phase, performance.now())
    },
    end() {
      if (!navigating || disposed) return
      navigating = false
      scheduleSettle()
    }
  }
}
