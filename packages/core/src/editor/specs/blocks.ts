import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { specBlockText } from '@open-pencil/scene-graph/generated'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { recordEditAsync } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { replaceSpecBlocks } from '#core/specs'
import {
  joinSpecBlock,
  proseBlock,
  shorthandSpecBlock,
  splitSpecBlock,
  type ProseBlock,
  type SpecBlockEdit
} from '#core/specs/edit'
import type { TextEditor } from '#core/text/editor'

/** The text editing a block edit ends and starts again in another block. */
export interface SpecBlockTextEditing {
  startTextEditing: (nodeId: string) => void
  commitTextEdit: () => void
  textSelectionChanged: () => void
}

/** Where the caret goes from a block: into the block before or after it. */
export type SpecBlockDirection = 'up' | 'down' | 'left' | 'right'

/** The prose block whose text is being edited, the editor, and its caret, with nothing selected. */
interface EditedBlock {
  prose: ProseBlock
  caret: number
  editor: TextEditor
  spec: SceneNode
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
  function editedBlock(): EditedBlock | null {
    const id = ctx.state.editingTextId
    const editor = ctx.getTextEditor()
    const node = id ? ctx.graph.getNode(id) : undefined
    const caret = editor?.caretIndex
    if (!node || !editor || caret === null || caret === undefined || editor.hasSelection())
      return null
    const prose = proseBlock(ctx.graph, node)
    const spec = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
    return prose && spec ? { prose, caret, editor, spec } : null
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
    const { prose, spec } = edited
    const typed = prose.text.text
    const edit = await compute
    const current = graph.getNode(prose.layer.id)
    if (!edit || ctx.graph !== graph || ctx.state.editingTextId !== prose.layer.id) return
    if (current?.text !== typed) return
    text.commitTextEdit()
    await recordEditAsync(ctx, { label }, async () => {
      await replaceSpecBlocks(graph, spec.id, edit.index, edit.count, edit.blocks)
      ctx.runLayoutForNode(spec.id)
    })
    const focus = edit.focus
    const layer = focus ? graph.getNode(spec.childIds[edit.index + focus.block] ?? '') : undefined
    const typedInto = layer && specBlockText(graph, layer)
    if (focus && typedInto) {
      editAt(typedInto, focus.tail)
    } else {
      const before = neighbour(spec, edit.index, -1)
      if (before) editAt(before, 0)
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
      const lastLine = value.lastIndexOf('\n') + 1
      if (caret !== value.length || value.slice(lastLine) !== '') return null
    }
    return apply('Split block', edited, splitSpecBlock(prose, caret))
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
    const leaves: Record<SpecBlockDirection, () => boolean> = {
      up: () => editor.caretOnEdgeLine('first'),
      down: () => editor.caretOnEdgeLine('last'),
      left: () => caret === 0,
      right: () => caret === length
    }
    if (!leaves[direction]()) return false
    const backward = direction === 'up' || direction === 'left'
    const target = neighbour(spec, prose.index, backward ? -1 : 1)
    if (!target) return false
    if (direction === 'left' || direction === 'right') {
      editAt(target, direction === 'left' ? 0 : target.text.length)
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

  return {
    splitSpecBlockAtCaret,
    joinSpecBlockAtCaret,
    applySpecShorthand,
    moveIntoSpecBlock
  }
}
