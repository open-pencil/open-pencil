import type { Editor, SpecBlockDirection } from '@open-pencil/core'
import type { SceneNode, TextListType } from '@open-pencil/scene-graph'

import { extendSelectionForDeletion, handleNavigationKey } from './navigation'

type TextKeyboardOptions = {
  store: Editor
  canvasRef: { value: HTMLCanvasElement | null }
  getEditingNode: () => SceneNode | null
  isComposing: () => boolean
  insertText: (text: string, node: SceneNode) => void
  deleteText: (node: SceneNode, forward: boolean) => void
  resetBlink: () => void
  handleCopy: () => void
  handleCut: (node: SceneNode) => void
  handlePaste: (node: SceneNode) => Promise<void>
  toggleBold: (node: SceneNode) => void
  toggleItalic: (node: SceneNode) => void
  toggleUnderline: (node: SceneNode) => void
  toggleListType: (node: SceneNode, listType: Exclude<TextListType, 'NONE'>) => void
  changeIndentation: (node: SceneNode, delta: 1 | -1) => boolean
  /** Opens where a link for the selected characters is typed, on Mod+K, if the host has one. */
  addLink?: () => void
  /** Whether a spec's open `/` menu takes the key, before the text and its blocks do. */
  specInsertTakes: (e: KeyboardEvent) => boolean
}

/** The way each arrow key moves the caret out of a block. */
const ARROW_DIRECTIONS: Partial<Record<string, SpecBlockDirection>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right'
}

export function createTextKeyDownHandler(options: TextKeyboardOptions) {
  type MetaAction = (node: SceneNode) => void
  const metaKeyActions: Partial<Record<string, MetaAction>> = {
    KeyA: () => {
      options.store.textEditor?.selectAll()
      options.store.textSelectionChanged()
    },
    KeyC: () => options.handleCopy(),
    KeyX: (node) => options.handleCut(node),
    KeyV: (node) => void options.handlePaste(node),
    KeyB: (node) => options.toggleBold(node),
    KeyI: (node) => options.toggleItalic(node),
    KeyU: (node) => options.toggleUnderline(node),
    ...(options.addLink ? { KeyK: () => options.addLink?.() } : {})
  }

  // Figma's list shortcuts: ⌘⇧8 for bullets, ⌘⇧7 for numbers.
  const metaShiftKeyActions: Partial<Record<string, MetaAction>> = {
    Digit8: (node) => options.toggleListType(node, 'UNORDERED'),
    Digit7: (node) => options.toggleListType(node, 'ORDERED')
  }

  function handleMetaKey(e: KeyboardEvent, node: SceneNode) {
    const action = (e.shiftKey ? metaShiftKeyActions : metaKeyActions)[e.code]
    if (!action) return false
    action(node)
    e.preventDefault()
    return true
  }

  /** The spec block edit each key starts, or null when the key is the text editor's. */
  const specBlockEdits: Partial<Record<string, () => Promise<void> | null>> = {
    Enter: () => options.store.splitSpecBlockAtCaret(),
    Backspace: () => options.store.joinSpecBlockAtCaret()
  }

  /**
   * Whether a spec's blocks take a plain key: Enter and Backspace at a block's start edit the
   * blocks, which runs on its own after the key, and an arrow that leaves a block moves into the
   * next. Any other key, or one with a modifier, is the text editor's.
   */
  function specBlockTakes(e: KeyboardEvent, node: SceneNode): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false
    // Enter replaces the selection, so it goes first and Enter then splits or breaks the line.
    if (e.code === 'Enter' && options.store.textEditor?.hasSelection())
      options.deleteText(node, false)
    const started = specBlockEdits[e.code]?.()
    if (started) {
      void started
      return true
    }
    const direction = ARROW_DIRECTIONS[e.code]
    return direction !== undefined && options.store.moveIntoSpecBlock(direction)
  }

  return function onKeyDown(e: KeyboardEvent) {
    if (options.isComposing()) return
    const editor = options.store.textEditor
    const node = options.getEditingNode()
    if (!editor || !node) return

    const isMeta = e.metaKey || e.ctrlKey
    let textChanged = false

    if (options.specInsertTakes(e)) {
      options.resetBlink()
      e.preventDefault()
      return
    }

    if (e.code === 'Escape') {
      options.store.commitTextEdit()
      options.canvasRef.value?.focus()
      e.preventDefault()
      return
    }

    if (specBlockTakes(e, node)) {
      options.resetBlink()
      e.preventDefault()
      return
    }

    if (e.code === 'Enter') {
      // A new item of a spec's to-do list starts with its box.
      options.insertText(options.store.specLineBreak(), node)
      textChanged = true
    } else if (e.code === 'Tab' && !isMeta) {
      // Tab nests a list item and Shift+Tab unnests it; outside a list Tab keeps its default.
      if (!options.changeIndentation(node, e.shiftKey ? -1 : 1)) return
    } else if (e.code === 'Backspace' || e.code === 'Delete') {
      extendSelectionForDeletion(e, editor)
      options.deleteText(node, e.code === 'Delete')
      textChanged = true
    } else if (!handleNavigationKey(e, editor)) {
      if (!isMeta || !handleMetaKey(e, node)) return
      return
    }

    // Moving the caret changes no text: the overlay repaints and the panel follows it.
    if (!textChanged) options.store.textSelectionChanged()
    options.resetBlink()
    e.preventDefault()
  }
}
