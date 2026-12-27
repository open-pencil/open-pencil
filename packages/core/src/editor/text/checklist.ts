import { paragraphStyleAt, textVerticalOffset } from '@open-pencil/scene-graph/text'

import { checklistBoxIn } from '#core/canvas/text/checklist'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

/** What ticking a box needs of text editing: a change as a step after the typing before it. */
export interface ChecklistEditing {
  runTextEditStep: (change: () => void) => void
}

/** Ticking and clearing the boxes of checklist items. */
export function createChecklistActions(ctx: EditorContext, editing: ChecklistEditing) {
  /**
   * Ticks paragraph `paragraph` of a text's checklist, or clears its tick, as one undo step;
   * while the text is typed into, the step follows the typing before it.
   */
  function toggleChecklistItem(nodeId: string, paragraph: number): boolean {
    const node = ctx.graph.getNode(nodeId)
    const style = node && paragraphStyleAt(node.textParagraphs, paragraph)
    if (!node || style?.listType !== 'CHECKLIST') return false
    const textParagraphs = Array.from(
      { length: Math.max(node.textParagraphs.length, paragraph + 1) },
      (_, index) => {
        const current = paragraphStyleAt(node.textParagraphs, index)
        return index === paragraph ? { ...current, checked: !current.checked } : current
      }
    )
    const change = () =>
      recordEdit(ctx, { label: style.checked ? 'Clear checkbox' : 'Tick checkbox' }, () => {
        ctx.graph.updateNode(nodeId, { textParagraphs })
      })
    if (ctx.state.editingTextId === nodeId) editing.runTextEditStep(change)
    else change()
    ctx.requestRender()
    return true
  }

  /**
   * The paragraph whose checklist box a text draws at `x, y` in its own space, laid out afresh
   * when nobody types into it; null where there is none.
   */
  function checklistBoxAt(nodeId: string, x: number, y: number): number | null {
    const node = ctx.graph.getNode(nodeId)
    const renderer = ctx.getRenderer()
    if (node?.type !== 'TEXT' || !renderer) return null
    if (!node.textParagraphs.some((paragraph) => paragraph.listType === 'CHECKLIST')) return null
    const layout = renderer.buildParagraph(node)
    try {
      return checklistBoxIn(layout, node.text, x, y - textVerticalOffset(node, layout.getHeight()))
    } finally {
      layout.delete()
    }
  }

  return { toggleChecklistItem, checklistBoxAt }
}
