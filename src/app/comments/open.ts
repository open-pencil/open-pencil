import { ref } from 'vue'

import type { CommentRegion } from '@open-pencil/scene-graph'

import type { PickedMention } from '@/app/comments/mentions/links'
import type { EditorStore } from '@/app/editor/active-store'
import type { PagePoint } from '@/app/editor/pages/point'

/** Where an unsent comment sits: its pin, and an optional highlighted region. */
export interface CommentDraftPoint extends PagePoint {
  region?: CommentRegion
}

/** An unsent comment: its text and the people it names. */
export interface CommentDraft {
  text: string
  picked: PickedMention[]
}

export const EMPTY_COMMENT_DRAFT: CommentDraft = Object.freeze({ text: '', picked: [] })

/**
 * What the comment UI has open and half-written: the open thread, the new comment's pin and text,
 * and each thread's unsent reply. Each tab keeps its own while another is in front.
 */
export function createOpenComments() {
  const activeThreadId = ref<string | null>(null)
  const draft = ref<CommentDraftPoint | null>(null)
  const draftText = ref('')
  /** The people the new comment's text names, picked from the list; plain text names nobody. */
  const draftPicked = ref<PickedMention[]>([])
  const replyDrafts = ref(new Map<string, CommentDraft>())
  const parked = new WeakMap<
    EditorStore,
    {
      activeThreadId: string | null
      draft: CommentDraftPoint | null
      draftText: string
      draftPicked: PickedMention[]
      replyDrafts: Map<string, CommentDraft>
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
        draftPicked: draftPicked.value,
        replyDrafts: replyDrafts.value
      })
    const kept = to ? parked.get(to) : undefined
    if (to) parked.delete(to)
    activeThreadId.value = kept?.activeThreadId ?? null
    draft.value = kept?.draft ?? null
    draftText.value = kept?.draftText ?? ''
    draftPicked.value = kept?.draftPicked ?? []
    replyDrafts.value = kept?.replyDrafts ?? new Map()
  }

  /** A thread's unsent reply. */
  function replyDraftOf(threadId: string): CommentDraft {
    return replyDrafts.value.get(threadId) ?? EMPTY_COMMENT_DRAFT
  }

  function setReplyDraft(threadId: string, draft: CommentDraft): void {
    const next = new Map(replyDrafts.value)
    if (draft.text) next.set(threadId, draft)
    else next.delete(threadId)
    replyDrafts.value = next
  }

  return { activeThreadId, draft, draftText, draftPicked, replyDraftOf, setReplyDraft, swap }
}
