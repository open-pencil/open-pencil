import type { Editor } from '@open-pencil/core'
import {
  applyStyleToRange,
  fontManager,
  getStyleAt,
  insertedStyleAt,
  toggleBoldInRange,
  toggleDecorationInRange,
  toggleItalicInRange
} from '@open-pencil/core/text'
import type { CharacterStyleOverride, SceneNode } from '@open-pencil/scene-graph'

export function createTextFormattingActions(
  store: Editor,
  typingStyleAtCaret: (index: number) => CharacterStyleOverride | null,
  setTypingStyleAtCaret: (index: number, style: CharacterStyleOverride) => void
) {
  function applyFormatting(nodeId: string, changes: Partial<SceneNode>, label: string) {
    store.runTextEditStep(() => store.updateNodeWithUndo(nodeId, changes, label))
    const updated = store.graph.getNode(nodeId)
    if (updated) store.textEditor?.rebuildParagraph(updated)
    store.requestRender()
  }

  /** Whether the family has the face every character in the range takes with these runs. */
  function rangeOffersFaces(
    node: SceneNode,
    runs: SceneNode['styleRuns'],
    [start, end]: [number, number]
  ) {
    for (let index = start; index < end; index++) {
      const style = getStyleAt(runs, index)
      const weight = style.fontWeight ?? node.fontWeight
      if (!fontManager.offersFace(node.fontFamily, weight, style.italic ?? node.italic))
        return false
    }
    return true
  }

  // A family without the face the toggle would set is left as it is, as in Figma.
  function toggleBold(node: SceneNode) {
    const editor = store.textEditor
    const range = editor?.getSelectionRange()
    if (range) {
      const { runs } = toggleBoldInRange(
        node.styleRuns,
        range[0],
        range[1],
        node.fontWeight,
        node.text.length
      )
      if (!rangeOffersFaces(node, runs, range)) return
      applyFormatting(node.id, { styleRuns: runs }, 'Toggle bold')
    } else {
      const fontWeight = node.fontWeight >= 700 ? 400 : 700
      if (!fontManager.offersFace(node.fontFamily, fontWeight, node.italic)) return
      applyFormatting(node.id, { fontWeight }, 'Toggle bold')
    }
  }

  function toggleItalic(node: SceneNode) {
    const editor = store.textEditor
    const range = editor?.getSelectionRange()
    if (range) {
      const { runs } = toggleItalicInRange(
        node.styleRuns,
        range[0],
        range[1],
        node.italic,
        node.text.length
      )
      if (!rangeOffersFaces(node, runs, range)) return
      applyFormatting(node.id, { styleRuns: runs }, 'Toggle italic')
    } else {
      if (!fontManager.offersFace(node.fontFamily, node.fontWeight, !node.italic)) return
      applyFormatting(node.id, { italic: !node.italic }, 'Toggle italic')
    }
  }

  function toggleDecoration(node: SceneNode, decoration: 'UNDERLINE' | 'STRIKETHROUGH') {
    const editor = store.textEditor
    const range = editor?.getSelectionRange()
    if (range) {
      const toggled = toggleDecorationInRange(
        node.styleRuns,
        range[0],
        range[1],
        decoration,
        node.textDecoration,
        node.text.length
      )
      const runs =
        node.textDecoration !== 'NONE' && toggled.newDeco === 'NONE'
          ? applyStyleToRange(
              node.styleRuns,
              range[0],
              range[1],
              { textDecoration: 'NONE' },
              node.text.length
            )
          : toggled.runs
      applyFormatting(node.id, { styleRuns: runs }, `Toggle ${decoration.toLowerCase()}`)
      return
    }
    const caret = editor?.caretIndex
    if (caret !== null && caret !== undefined) {
      const typing =
        typingStyleAtCaret(caret) ??
        insertedStyleAt(node.styleRuns, node.text.length, caret, 'BEFORE')
      const source = Math.min(Math.max(caret - 1, 0), Math.max(node.text.length - 1, 0))
      const inherited = getStyleAt(node.styleRuns, source).textDecoration ?? node.textDecoration
      const current = typing.textDecoration ?? inherited
      setTypingStyleAtCaret(caret, {
        ...typing,
        textDecoration: current === decoration ? 'NONE' : decoration
      })
      store.requestRender()
      return
    }
    applyFormatting(
      node.id,
      { textDecoration: node.textDecoration === decoration ? 'NONE' : decoration },
      `Toggle ${decoration.toLowerCase()}`
    )
  }

  function toggleUnderline(node: SceneNode) {
    toggleDecoration(node, 'UNDERLINE')
  }

  function toggleStrikethrough(node: SceneNode) {
    toggleDecoration(node, 'STRIKETHROUGH')
  }

  function setAlignment(node: SceneNode, textAlignHorizontal: SceneNode['textAlignHorizontal']) {
    applyFormatting(
      node.id,
      { textAlignHorizontal },
      `Align text ${textAlignHorizontal.toLowerCase()}`
    )
  }

  return { toggleBold, toggleItalic, toggleUnderline, toggleStrikethrough, setAlignment }
}
