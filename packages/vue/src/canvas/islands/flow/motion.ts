import { useRafFn } from '@vueuse/core'
import { ref, watch } from 'vue'

import { flowMovePosition, flowMoveSeconds, previewSeconds, type FlowMove } from '@open-pencil/core'

/** How far along a flow's move is, drawn frame by frame until `settle` ends it. */
export function useFlowMotion(move: () => FlowMove | null, settle: (key: number) => void) {
  const position = ref(1)
  let start = 0
  const frames = useRafFn(
    () => {
      const current = move()
      if (!current) return frames.pause()
      const elapsed = previewSeconds() - start
      if (elapsed >= flowMoveSeconds(current)) settle(current.key)
      else position.value = flowMovePosition(current, elapsed)
    },
    { immediate: false }
  )
  watch(
    move,
    (current) => {
      if (!current) return frames.pause()
      start = previewSeconds()
      position.value = flowMovePosition(current, 0)
      frames.resume()
    },
    // Before anything is drawn, so a screen never shows where its move ends first.
    { flush: 'sync' }
  )
  return position
}
