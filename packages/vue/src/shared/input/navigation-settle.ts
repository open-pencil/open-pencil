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
