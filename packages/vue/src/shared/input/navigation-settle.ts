import { onScopeDispose } from 'vue'

import type { Editor } from '@open-pencil/core'

const NAVIGATION_SETTLE_DELAY_MS = 120

export function useNavigationSettle(editor: Editor) {
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  function becomeIdle() {
    settleTimer = null
    editor.setNavigationPhase('idle')
    editor.requestRepaint()
  }

  function scheduleSettle() {
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
    }
    editor.setNavigationPhase('settling')
    settleTimer = setTimeout(becomeIdle, NAVIGATION_SETTLE_DELAY_MS)
  }

  onScopeDispose(() => {
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      becomeIdle()
    }
  })

  return { scheduleSettle }
}
