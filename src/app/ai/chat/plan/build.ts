import { readSpecMarkdown } from '@open-pencil/core/specs'

import { appendPlanContext } from '@/app/ai/chat/context'
import { referenceLink } from '@/app/ai/chat/references/link'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * The message that builds the plan in spec `specId`: the person's request naming the spec, and
 * for the model the plan as the spec reads now, with the person's edits. Null once the spec is
 * gone.
 */
export async function planBuildSubmission(
  store: EditorStore,
  specId: string,
  request: (plan: string) => string
): Promise<ChatSubmission | null> {
  const spec = store.graph.getNode(specId)
  if (spec?.type !== 'SPEC') return null
  const markdown = await readSpecMarkdown(store.graph, spec)
  const text = request(referenceLink({ kind: 'node', id: spec.id, label: spec.name }))
  return {
    displayText: text,
    modelText: appendPlanContext(text, { id: spec.id, markdown }),
    images: [],
    nodes: []
  }
}
