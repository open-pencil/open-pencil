import { createSpecActions, createSpecMarkdownRecorder } from '#core/editor/specs'
import { createSpecBlockActions, type SpecBlockTextEditing } from '#core/editor/specs/blocks'
import { createSpecFormattingActions, type SpecFormattingEditing } from '#core/editor/specs/format'
import { createSpecTokenSync, type SpecTokenImport } from '#core/editor/specs/tokens'
import type { EditorContext } from '#core/editor/types'

/**
 * Everything the editor does with specs: placing and writing them, editing them block by block,
 * and formatting the block typed into, their Markdown recorded as their blocks change.
 */
export function createSpecEditing(
  ctx: EditorContext,
  editing: SpecBlockTextEditing & SpecFormattingEditing & SpecTokenImport
) {
  createSpecMarkdownRecorder(ctx)
  const sync = createSpecTokenSync(ctx, editing)
  return {
    ...createSpecActions(ctx, sync),
    ...createSpecBlockActions(ctx, editing),
    ...createSpecFormattingActions(ctx, editing)
  }
}
