import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { specBlockText } from '@open-pencil/scene-graph/generated'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

import { recordEdit, recordEditAsync } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { replaceSpecBlocks, specBlockOf, specBlockState } from '#core/specs'
import {
  insertSpecBlock,
  isEmptyLine,
  joinSpecBlock,
  lastLineStart,
  proseBlock,
  shorthandSpecBlock,
  splitSpecBlock,
  turnSpecBlockInto as turnBlockInto,
  typedMark,
  type ProseBlock,
  type SpecBlockType,
  type SpecBlockEdit,
  type SpecInsertion
} from '#core/specs/edit'
import { taskBoxAfterBreak } from '#core/specs/text'
import type { TextEditor } from '#core/text/editor'

/** The text editing a block edit ends and starts again in another block. */
export interface SpecBlockTextEditing {
  startTextEditing: (nodeId: string) => void
  commitTextEdit: () => void
  textSelectionChanged: () => void
  /** Runs a change to the text being edited as an undo step after the typing before it. */
  runTextEditStep: (change: () => void) => void
}

/** Where the caret goes from a block: into the block before or after it. */
export type SpecBlockDirection = 'up' | 'down' | 'left' | 'right'

/** The prose block whose text is being edited, the editor, and its caret, with nothing selected. */
interface EditedBlock {
  prose: ProseBlock
  caret: number
  editor: TextEditor
  spec: SceneNode
  /** The text typed into: the block's own layer, or a code block's text inside it. */
  textId: string
}

/** A layer's offset from its spec's top-left, in the spec's own space. */
function offsetInSpec(graph: SceneGraph, node: SceneNode, spec: SceneNode): Vector {
  let x = 0
  let y = 0
  for (let at: SceneNode | undefined = node; at && at.id !== spec.id;) {
    x += at.x
    y += at.y
    at = at.parentId ? graph.getNode(at.parentId) : undefined
  }
  return { x, y }
}

/**
 * Editing a spec block by block from the keyboard, as in a document: Enter splits a block or leaves
 * a list, Backspace at a block's start joins it to the one before, typed shorthand such as `## `
 * turns a paragraph into another kind, and the arrow keys go on into the next block. Each change
 * of blocks is one undo step after the typing before it, its Markdown written by Comark.
 */
export function createSpecBlockActions(ctx: EditorContext, text: SpecBlockTextEditing) {
  /** The text being edited now, read afresh after an edit waited. */
  function editingText(): string | null {
    return ctx.state.editingTextId
  }

  function editedBlock(): EditedBlock | null {
    const id = ctx.state.editingTextId
    const editor = ctx.getTextEditor()
    const node = id ? ctx.graph.getNode(id) : undefined
    const caret = editor?.caretIndex
    if (!node || !editor || caret === null || caret === undefined || editor.hasSelection())
      return null
    const prose = proseBlock(ctx.graph, node)
    const spec = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
    return prose && spec ? { prose, caret, editor, spec, textId: node.id } : null
  }

  /** The prose block nearest before (`step` -1) or after (+1) the block at `index`. */
  function neighbour(spec: SceneNode, index: number, step: 1 | -1): SceneNode | undefined {
    for (let at = index + step; at >= 0 && at < spec.childIds.length; at += step) {
      const layer = ctx.graph.getNode(spec.childIds[at])
      const typed = layer && specBlockText(ctx.graph, layer)
      if (typed) return typed
    }
    return undefined
  }

  /** Edits `node`'s text, the caret `tail` characters before its end. */
  function editAt(node: SceneNode, tail: number) {
    text.startTextEditing(node.id)
    ctx.getTextEditor()?.setCaret(node.text.length - tail)
    text.textSelectionChanged()
  }

  /**
   * Applies `compute`'s edit of the blocks once Comark has written it, unless the text changed
   * meanwhile: the typing before it becomes a step, the blocks are drawn again as one more, and
   * typing goes on where the edit says.
   */
  async function apply(
    label: string,
    edited: EditedBlock,
    compute: Promise<SpecBlockEdit | null>
  ): Promise<void> {
    const graph = ctx.graph
    const { prose, spec, textId } = edited
    const typed = prose.text.text
    // The layers the edit is computed against, which it replaces only while they are in place.
    const layers = [...spec.childIds]
    const edit = await compute
    const current = graph.getNode(textId)
    if (!edit || ctx.graph !== graph || ctx.state.editingTextId !== textId) return
    if (current?.text !== typed) return
    text.commitTextEdit()
    // What each replaced block shows now, which a collaborator's edit before its turn would change.
    const replaced = layers.slice(edit.index, edit.index + edit.count).map((id) => {
      const layer = graph.getNode(id)
      return { id, shown: layer ? specBlockState(graph, layer) : null }
    })
    // Where typing goes on when the edit draws no block: the prose block before it.
    const previous = neighbour(spec, edit.index, -1)
    let drawn: SceneNode[]
    try {
      drawn = await recordEditAsync(ctx, { label }, async () => {
        const result = await replaceSpecBlocks(graph, spec.id, replaced, edit.blocks)
        ctx.runLayoutForNode(spec.id)
        return result
      })
    } catch {
      // The spec changed while Comark wrote the blocks: the edit undid itself, the typing stays,
      // and typing goes on where it was unless another text was started meanwhile.
      const layer = graph.getNode(textId)
      if (!editingText() && layer) editAt(layer, typed.length - edited.caret)
      ctx.requestRender()
      return
    }
    // Typing goes on in the blocks unless another text was started meanwhile.
    if (!editingText()) {
      const layer = edit.focus ? drawn[edit.focus.block] : undefined
      const typedInto = layer && specBlockText(graph, layer)
      const before = previous && graph.getNode(previous.id) ? previous : undefined
      if (edit.focus && typedInto) editAt(typedInto, edit.focus.tail)
      else if (before) editAt(before, 0)
    }
    ctx.requestRender()
  }

  /**
   * Enter in a spec block: splits a paragraph or heading at the caret, turns a code fence into a
   * code block, or leaves a list or quote from its empty last line. Null when the key is the text
   * editor's, a new line or list item, which it then handles.
   */
  function splitSpecBlockAtCaret(): Promise<void> | null {
    const edited = editedBlock()
    if (!edited) return null
    const { prose, caret } = edited
    if (prose.block.kind === 'list' || prose.block.kind === 'quote') {
      const value = prose.text.text
      const lastLine = value.slice(lastLineStart(value))
      if (caret !== value.length || !isEmptyLine(lastLine, prose.block.kind)) return null
    }
    return apply('Split block', edited, splitSpecBlock(prose, caret))
  }

  /**
   * The line break Enter types when no block edit takes it: in a to-do list the new item starts
   * with an open box, as in a document.
   */
  function specLineBreak(): string {
    const edited = editedBlock()
    if (edited?.prose.block.kind !== 'list') return '\n'
    return `\n${taskBoxAfterBreak(edited.prose.text.text, edited.caret)}`
  }

  /**
   * Backspace at the start of a spec block: joins it to the prose block before it, or removes it
   * when it is empty after a block of another kind. Null when the key is the text editor's.
   */
  function joinSpecBlockAtCaret(): Promise<void> | null {
    const edited = editedBlock()
    if (edited?.caret !== 0) return null
    const { prose, spec } = edited
    const previous = ctx.graph.getNode(spec.childIds[prose.index - 1] ?? '')
    const joins = previous ? proseBlock(ctx.graph, previous) !== null : false
    if (!joins && prose.text.text !== '') return null
    return apply('Join blocks', edited, joinSpecBlock(ctx.graph, prose, previous))
  }

  /**
   * After a typed `*`, `_`, `~`, or backtick: inline Markdown it closes, such as `**bold**`,
   * takes its style and loses its delimiters, as an undo step after the typing before it.
   */
  function applySpecInlineMark(): Promise<void> | null {
    const edited = editedBlock()
    if (!edited) return null
    const { prose, caret } = edited
    const typed = prose.text.text
    return (async () => {
      const mark = await typedMark({ ...prose.text, text: typed }, caret)
      const node = ctx.graph.getNode(prose.layer.id)
      if (!mark || editingText() !== prose.layer.id || node?.text !== typed) return
      text.runTextEditStep(() =>
        recordEdit(ctx, { label: 'Format text' }, () => {
          ctx.graph.updateNode(prose.layer.id, mark.changes)
        })
      )
      const editor = ctx.getTextEditor()
      editor?.setCaret(mark.caret)
      // Typing goes on in the words' own style, not the mark's.
      editor?.setTypingStyle(mark.typingStyle)
      text.textSelectionChanged()
      ctx.requestRender()
    })()
  }

  /**
   * Turns the block being typed into, prose or code, into a block of `type`, as the Design
   * panel's Block field does, as one undo step after the typing before it.
   */
  function turnSpecBlockInto(type: SpecBlockType): Promise<void> | null {
    const graph = ctx.graph
    const id = ctx.state.editingTextId
    const node = id ? graph.getNode(id) : undefined
    const editor = ctx.getTextEditor()
    const found = node && specBlockOf(graph, node)
    const block = found ? readSpecBlock(found.layer) : null
    if (!node || !editor || !found || !block) return null
    const index = found.spec.childIds.indexOf(found.layer.id)
    const caret = editor.caretIndex ?? node.text.length
    const prose: ProseBlock = { layer: found.layer, block, text: node, index }
    const edited: EditedBlock = { prose, caret, editor, spec: found.spec, textId: node.id }
    const tail = node.text.length - caret
    return apply('Turn into', edited, turnBlockInto(block, node, index, tail, type))
  }

  /** After a typed space: turns a paragraph that starts with shorthand into its kind. */
  function applySpecShorthand(): Promise<void> | null {
    const edited = editedBlock()
    if (edited?.prose.block.kind !== 'paragraph') return null
    return apply('Turn into', edited, shorthandSpecBlock(edited.prose, edited.caret))
  }

  /**
   * Moves the caret into the next prose block when the key would take it out of this one: up
   * from its first line, down from its last, left from its start, or right from its end. False
   * when the caret stays in the block, which the text editor moves then.
   */
  function moveIntoSpecBlock(direction: SpecBlockDirection): boolean {
    const edited = editedBlock()
    if (!edited) return false
    const { prose, caret, editor, spec } = edited
    const length = prose.text.text.length
    // In right-to-left text, the left arrow goes on to later characters, as the editor moves it.
    const rtl = editor.state?.textDirection === 'RTL'
    const backward =
      direction === 'up' || (direction === 'left' ? !rtl : direction === 'right' && rtl)
    const leaves =
      direction === 'up' || direction === 'down'
        ? editor.caretOnEdgeLine(backward ? 'first' : 'last')
        : caret === (backward ? 0 : length)
    if (!leaves) return false
    const target = neighbour(spec, prose.index, backward ? -1 : 1)
    if (!target) return false
    if (direction === 'left' || direction === 'right') {
      // Into the end of the block before, or the start of the block after.
      editAt(target, backward ? 0 : target.text.length)
      return true
    }
    // Up and down keep the caret's place across, as they do between lines.
    const rect = editor.getCaretRect()
    const from = offsetInSpec(ctx.graph, prose.layer, spec)
    const to = offsetInSpec(ctx.graph, target, spec)
    text.startTextEditing(target.id)
    const x = (rect?.x ?? 0) + from.x - to.x
    ctx.getTextEditor()?.setCursorAt(x, backward ? target.height - 1 : 1)
    text.textSelectionChanged()
    return true
  }

  /**
   * After a typed `/`: opens the menu of blocks to insert, when the `/` starts a word of a prose
   * block, as Figma's does.
   */
  function openSpecInsertMenu(): boolean {
    const edited = editedBlock()
    if (!edited) return false
    const { prose, caret, textId } = edited
    const typed = prose.text.text
    if (typed[caret - 1] !== '/' || /\S/.test(typed[caret - 2] ?? ' ')) return false
    ctx.state.specInsertMenu = { textId, slash: caret - 1, highlighted: 0 }
    return true
  }

  /**
   * What is typed after the open menu's `/`, which picks its options; null once the menu is
   * closed, or the caret, a selection, or the text has left it.
   */
  function specInsertQuery(): string | null {
    void ctx.state.textSelectionVersion
    const menu = ctx.state.specInsertMenu
    const edited = editedBlock()
    if (!menu || edited?.textId !== menu.textId) return null
    const typed = edited.prose.text.text
    if (typed[menu.slash] !== '/' || edited.caret <= menu.slash) return null
    const query = typed.slice(menu.slash + 1, edited.caret)
    return query.includes('\n') ? null : query
  }

  function closeSpecInsertMenu() {
    ctx.state.specInsertMenu = null
  }

  /** Highlights the open menu's option at `index`, which Enter picks. */
  function highlightSpecInsertOption(index: number) {
    const menu = ctx.state.specInsertMenu
    if (menu) ctx.state.specInsertMenu = { ...menu, highlighted: index }
  }

  /**
   * Inserts the menu's pick in place of its `/` and what follows it, as one undo step after the
   * typing before it; null when the menu has closed.
   */
  function insertSpecBlockAtSlash(insertion: SpecInsertion): Promise<void> | null {
    const menu = ctx.state.specInsertMenu
    const edited = editedBlock()
    closeSpecInsertMenu()
    if (!menu || !edited || edited.textId !== menu.textId) return null
    const edit = insertSpecBlock(edited.prose, menu.slash, edited.caret, insertion)
    return apply('Insert block', edited, edit)
  }

  return {
    openSpecInsertMenu,
    specInsertQuery,
    closeSpecInsertMenu,
    highlightSpecInsertOption,
    insertSpecBlockAtSlash,
    splitSpecBlockAtCaret,
    specLineBreak,
    joinSpecBlockAtCaret,
    applySpecShorthand,
    applySpecInlineMark,
    turnSpecBlockInto,
    moveIntoSpecBlock
  }
}
