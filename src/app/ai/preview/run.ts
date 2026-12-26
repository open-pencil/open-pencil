import { useEventListener } from '@vueuse/core'

import { createCanvasJSXPreview } from '@/app/ai/preview/canvas'
import type { PreviewTool } from '@/app/ai/preview/input'
import { markRunPreview, runAgentId, runPageId } from '@/app/ai/reply/run'
import type { EditorStore } from '@/app/editor/active-store'
import { publishAgentPreview } from '@/app/presence/preview-stream'

/**
 * The chat run's preview of streamed `render`, `create_spec`, and `set_spec` input: drawn on this
 * canvas, with the run's agent pointing at what it builds, and published so a room shows it to
 * everyone else as it streams.
 */
export function createRunPreview(store: EditorStore) {
  const preview = createCanvasJSXPreview(store, () => runPageId(store), {
    onFocus: (focus) => markRunPreview(store, focus)
  })

  /** Stops each call's abort listener; the request's signal outlives the calls it covers. */
  const stopAbortListeners = new Map<string, () => void>()

  function stopAbortListener(callId: string): void {
    stopAbortListeners.get(callId)?.()
    stopAbortListeners.delete(callId)
  }

  return {
    start(callId: string, tool: PreviewTool, signal?: AbortSignal): void {
      preview.start(callId, tool, signal)
      const agentId = runAgentId(store)
      if (!agentId) return
      const pageId = runPageId(store)
      publishAgentPreview(store, { type: 'start', agentId, callId, tool, pageId })
      // A stopped call ends its preview here, so it ends everywhere else too.
      if (signal) {
        stopAbortListener(callId)
        stopAbortListeners.set(
          callId,
          useEventListener(
            signal,
            'abort',
            () => {
              stopAbortListeners.delete(callId)
              publishAgentPreview(store, { type: 'finish', agentId, callId })
            },
            { once: true }
          )
        )
      }
    },
    delta(callId: string, text: string): void {
      preview.delta(callId, text)
      const agentId = runAgentId(store)
      if (agentId) publishAgentPreview(store, { type: 'delta', agentId, callId, text })
    },
    finish(callId: string): void {
      stopAbortListener(callId)
      preview.finish(callId)
      const agentId = runAgentId(store)
      if (agentId) publishAgentPreview(store, { type: 'finish', agentId, callId })
    },
    clear(): void {
      for (const stop of stopAbortListeners.values()) stop()
      stopAbortListeners.clear()
      preview.clear()
      const agentId = runAgentId(store)
      if (agentId) publishAgentPreview(store, { type: 'clear', agentId })
    }
  }
}
