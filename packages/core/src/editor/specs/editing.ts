import { createSpecActions, createSpecMarkdownRecorder } from '#core/editor/specs'
import { createSpecBlockActions, type SpecBlockTextEditing } from '#core/editor/specs/blocks'
import { createSpecFormattingActions, type SpecFormattingEditing } from '#core/editor/specs/format'
import { createSpecTokenSync } from '#core/editor/specs/tokens'
import type { EditorContext } from '#core/editor/types'

/**
 * Everything the editor does with specs: placing and writing them, editing them block by block,
 * and formatting the block typed into, their Markdown recorded as their blocks change.
 */
export function createSpecEditing(
  ctx: EditorContext,
  editing: SpecBlockTextEditing & SpecFormattingEditing
) {
  createSpecMarkdownRecorder(ctx)
  createSpecTokenSync(ctx)
  return {
    ...createSpecActions(ctx),
    ...createSpecBlockActions(ctx, editing),
    ...createSpecFormattingActions(ctx, editing)
  }
}
