import { StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'

/** The lines a Markdown block is written on, counting from 0, and the layer that draws it. */
export interface BlockLines {
  firstLine: number
  lastLine: number
  nodeId: string
}

/** A block where it is in the document now, and the layer that draws it. */
interface LinkedBlock {
  from: number
  to: number
  nodeId: string
}

/** The document is now drawn as these blocks, by their lines as written in it. */
export const setBlockLinks = StateEffect.define<readonly BlockLines[]>()

/**
 * Each block and its layer, set when the document is drawn and moved through the edits made
 * since, so a block keeps its layer while what is typed waits to be drawn.
 */
const linkedBlocks = StateField.define<readonly LinkedBlock[]>({
  create: () => [],
  update(blocks, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(setBlockLinks)) continue
      const { doc } = tr.state
      return effect.value.flatMap(({ firstLine, lastLine, nodeId }) =>
        lastLine < doc.lines
          ? [{ from: doc.line(firstLine + 1).from, to: doc.line(lastLine + 1).to, nodeId }]
          : []
      )
    }
    if (!tr.docChanged) return blocks
    return blocks.flatMap((block) => {
      const from = tr.changes.mapPos(block.from, 1)
      const to = tr.changes.mapPos(block.to, -1)
      // A block whose text was deleted links nothing, so the cursor there marks no layer.
      return from < to ? [{ ...block, from, to }] : []
    })
  }
})

/** The block around `pos`, or null between blocks. */
function blockAt(blocks: readonly LinkedBlock[], pos: number): LinkedBlock | null {
  return blocks.find((block) => block.from <= pos && pos <= block.to) ?? null
}

function blockDecorations(view: EditorView, block: LinkedBlock | null): DecorationSet {
  if (!block) return Decoration.none
  const { doc } = view.state
  const mark = Decoration.line({ class: 'cm-layer-block' })
  const first = doc.lineAt(block.from).number
  const last = doc.lineAt(block.to).number
  return Decoration.set(
    Array.from({ length: last - first + 1 }, (_, index) => mark.range(doc.line(first + index).from))
  )
}

const blockTheme = EditorView.baseTheme({
  '.cm-line.cm-layer-block': { boxShadow: 'inset 2px 0 rgb(59 130 246 / 0.7)' }
})

/**
 * Links Markdown blocks to the layers that draw them, as `layerLinks` links JSX elements: while
 * the editor has focus, the block around the cursor marks its layer and its lines.
 */
export function blockLinks(onActive: (nodeIds: readonly string[] | null) => void): Extension {
  const activeBlock = ViewPlugin.fromClass(
    class {
      active: LinkedBlock | null = null
      decorations: DecorationSet = Decoration.none

      constructor(readonly view: EditorView) {
        this.refresh()
      }

      update(update: ViewUpdate) {
        const relinked = update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(setBlockLinks))
        )
        if (update.docChanged || update.selectionSet || update.focusChanged || relinked)
          this.refresh()
      }

      destroy() {
        if (this.active) onActive(null)
      }

      refresh() {
        const { state } = this.view
        const blocks = state.field(linkedBlocks)
        const block = this.view.hasFocus ? blockAt(blocks, state.selection.main.head) : null
        const changed = block?.nodeId !== this.active?.nodeId
        this.active = block
        this.decorations = blockDecorations(this.view, block)
        if (changed) onActive(block ? [block.nodeId] : null)
      }
    },
    { decorations: (plugin) => plugin.decorations }
  )
  return [linkedBlocks, activeBlock, blockTheme]
}
