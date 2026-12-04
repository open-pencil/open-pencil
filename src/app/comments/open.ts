import { computed, ref, type WritableComputedRef } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import type { PagePoint } from '@/app/editor/pages/point'

/**
 * What the comment UI has open and half-written: the open thread, the new comment's pin and text,
 * and each thread's unsent reply. Each tab keeps its own while another is in front.
 */
export function createOpenComments() {
  const activeThreadId = ref<string | null>(null)
  const draft = ref<PagePoint | null>(null)
  const draftText = ref('')
  const replyDrafts = ref(new Map<string, string>())
  const parked = new WeakMap<
    EditorStore,
    {
      activeThreadId: string | null
      draft: PagePoint | null
      draftText: string
      replyDrafts: Map<string, string>
    }
  >()

  /**
   * Another document's comments show: a tab left keeps what it had for when it comes back, and a
   * document replaced in its tab (`from` null) leaves nothing of the last one.
   */
  function swap({ from, to }: { from: EditorStore | null; to: EditorStore | null }): void {
    if (from)
      parked.set(from, {
        activeThreadId: activeThreadId.value,
        draft: draft.value,
        draftText: draftText.value,
        replyDrafts: replyDrafts.value
      })
    const kept = to ? parked.get(to) : undefined
    if (to) parked.delete(to)
    activeThreadId.value = kept?.activeThreadId ?? null
    draft.value = kept?.draft ?? null
    draftText.value = kept?.draftText ?? ''
    replyDrafts.value = kept?.replyDrafts ?? new Map()
  }

  /** A thread's unsent reply. */
  function replyDraft(threadId: string): WritableComputedRef<string> {
    return computed({
      get: () => replyDrafts.value.get(threadId) ?? '',
      set: (text) => {
        const next = new Map(replyDrafts.value)
        if (text) next.set(threadId, text)
        else next.delete(threadId)
        replyDrafts.value = next
      }
    })
  }

  return { activeThreadId, draft, draftText, replyDraft, swap }
}
