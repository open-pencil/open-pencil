import type { SceneNode } from '@open-pencil/scene-graph'
import { faceLoadKey } from '@open-pencil/scene-graph/font-style'
import { SPEC_CODE_FONT_FAMILY } from '@open-pencil/scene-graph/generated'

import type { EditorContext } from '#core/editor/types'
import { specBlockOf } from '#core/specs'
import { heavierWeight } from '#core/specs/text'

/** The marks Markdown can give a block's words, which its Design panel toggles. */
export type SpecMark = 'bold' | 'italic' | 'strikethrough' | 'code'

/** The text of the spec block being typed into, and the marks its selection has. */
export interface SpecFormatting {
  textId: string
  marks: SpecMark[]
}

/** What spec formatting needs of the editor: the selection's style and a ranged update. */
export interface SpecFormattingEditing {
  getTextSelectionStyle: (node: SceneNode) => Partial<SceneNode> | null
  updateNodeWithUndo: (id: string, changes: Partial<SceneNode>, label?: string) => void
}

/**
 * Formatting the words of the spec block being typed into with the marks Markdown has, relative
 * to the block's own style as Markdown reads them: bold is heavier than the block, so a heading's
 * bold words are heavier than the heading.
 */
export function createSpecFormattingActions(ctx: EditorContext, editing: SpecFormattingEditing) {
  /** The text being typed into, when it is a spec block's. */
  function editedSpecText(): SceneNode | null {
    const id = ctx.state.editingTextId
    const node = id ? ctx.graph.getNode(id) : undefined
    return node && specBlockOf(ctx.graph, node) ? node : null
  }

  /** The spec block being typed into and the marks its selection, or caret, has; else null. */
  function specFormatting(): SpecFormatting | null {
    void ctx.state.textSelectionVersion
    const text = editedSpecText()
    if (!text) return null
    const style = editing.getTextSelectionStyle(text) ?? {}
    const marks: SpecMark[] = []
    if ((style.fontWeight ?? text.fontWeight) > text.fontWeight) marks.push('bold')
    if ((style.italic ?? text.italic) && !text.italic) marks.push('italic')
    if (style.textDecoration === 'STRIKETHROUGH') marks.push('strikethrough')
    const family = style.fontFamily ?? text.fontFamily
    if (family === SPEC_CODE_FONT_FAMILY && text.fontFamily !== SPEC_CODE_FONT_FAMILY)
      marks.push('code')
    return { textId: text.id, marks }
  }

  /** The changes that give the selection `mark`, or take it away when it has it. */
  function markChanges(text: SceneNode, mark: SpecMark, on: boolean): Partial<SceneNode> {
    const changes: Record<SpecMark, () => Partial<SceneNode>> = {
      bold: () => ({ fontWeight: on ? heavierWeight(text.fontWeight) : text.fontWeight }),
      italic: () => ({ italic: on }),
      strikethrough: () => ({ textDecoration: on ? 'STRIKETHROUGH' : 'NONE' }),
      code: () => ({ fontFamily: on ? SPEC_CODE_FONT_FAMILY : text.fontFamily })
    }
    return changes[mark]()
  }

  /**
   * Gives the selected words of the spec block being typed into `mark`, or takes it away when
   * they have it, as one undo step; the face it needs is loaded first.
   */
  async function toggleSpecMark(mark: SpecMark): Promise<void> {
    const text = editedSpecText()
    const formatting = specFormatting()
    if (!text || !formatting) return
    const on = !formatting.marks.includes(mark)
    const changes = markChanges(text, mark, on)
    const style = editing.getTextSelectionStyle(text) ?? {}
    const family = changes.fontFamily ?? style.fontFamily ?? text.fontFamily
    const weight = changes.fontWeight ?? style.fontWeight ?? text.fontWeight
    const italic = changes.italic ?? style.italic ?? text.italic
    await ctx.loadFont(family, faceLoadKey(weight, italic))
    if (ctx.state.editingTextId !== text.id) return
    editing.updateNodeWithUndo(text.id, changes, `Toggle ${mark}`)
    ctx.requestRender()
  }

  return { specFormatting, toggleSpecMark }
}
