import { opacityFromBuffer, type Editor } from '@open-pencil/core'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'
import { randomHex } from '@open-pencil/std/random'

import type { useEditorCommands } from '#vue/editor/commands'
import { exitImageCrop, isImageCropDragging } from '#vue/shared/input/image-crop/mode'

import { focusedPlayingFrame } from './focus'

type EditorCommands = ReturnType<typeof useEditorCommands>

/** Digits typed within this long of each other set one opacity: 5 then 0 is 50%, not 0%. */
const OPACITY_TYPING_WINDOW_MS = 800

export interface EditorKeyActionsOptions {
  editor: Editor
  runCommand: EditorCommands['runCommand']
}

/** What the editor's keys do beyond running one command: Delete, Enter, Escape, Shift+A, digits. */
export function createEditorKeyActions({ editor, runCommand }: EditorKeyActionsOptions) {
  function hasNodeEditSelection() {
    return (
      editor.state.nodeEditState &&
      (editor.state.nodeEditState.selectedVertexIndices.size > 0 ||
        editor.state.nodeEditState.selectedSegmentIndices.size > 0 ||
        editor.state.nodeEditState.selectedHandles.size > 0)
    )
  }

  function smartDelete(altKey: boolean) {
    if (hasNodeEditSelection()) {
      if (altKey) editor.nodeEditBreakAtVertex()
      else editor.nodeEditDeleteSelected()
      return
    }
    runCommand('selection.delete')
  }

  function smartHealDelete() {
    if (!editor.state.nodeEditState?.selectedVertexIndices.size) return false
    return editor.nodeEditDeleteAndHealSelected()
  }

  function confirmOrEditSelection() {
    if (editor.state.imageCropEdit) {
      exitImageCrop(editor, true)
      return
    }
    if (editor.state.nodeEditState) {
      editor.exitNodeEditMode(true)
      return
    }
    if (editor.state.penState) {
      editor.penCommit(false)
      return
    }
    const node = editor.getSelectedNode()
    // Figma opens a selected vector's path, as a double-click does.
    if (node?.type === 'VECTOR') {
      editor.enterNodeEditMode(node.id)
      return
    }
    // A sticky note opens its body and a connector its label, all of it selected, keeping the
    // note or connector selected.
    const text = (node && generatedFrameText(editor.graph, node)) ?? node
    if (text?.type === 'TEXT') {
      requestAnimationFrame(() => {
        editor.startTextEditing(text.id)
        editor.textEditor?.selectAll()
        editor.requestRender()
      })
      return
    }
    runCommand('selection.selectChildren')
  }

  function escapeOrDeselect() {
    if (isImageCropDragging(editor)) return false
    if (editor.state.imageCropEdit) {
      exitImageCrop(editor)
      return true
    }
    if (editor.leaveCanvasView()) return true
    // From a control in a frame played in place, Escape stops the frame, as it leaves preview.
    const playing = focusedPlayingFrame(editor)
    if (playing !== null) {
      editor.stopFrame(playing)
      return true
    }
    if (editor.state.rotationPreview) {
      editor.setRotationPreview(null)
      return true
    }
    // Esc leaves the eyedropper without touching the selection or a waiting color picker.
    if (editor.state.activeTool === 'EYEDROPPER') {
      editor.setTool('SELECT')
      return true
    }
    if (editor.state.nodeEditState) {
      editor.exitNodeEditMode(true)
      return true
    }
    if (editor.state.pencilState) {
      editor.pencilCancel()
      return true
    }
    // Figma keeps the path drawn so far; a lone point has nothing to keep.
    if (editor.state.penState) {
      if (editor.state.penState.vertices.length >= 2) editor.penCommit(false)
      else editor.penCancel()
      return true
    }
    // Figma's Escape clears the selection at any depth; Shift+Enter is the way up a level.
    editor.exitContainers()
    editor.clearSelection()
    editor.setTool('SELECT')
    return true
  }

  function toggleAutoLayout() {
    const node = editor.getSelectedNode()
    if (node?.type === 'FRAME' && editor.getSelectedNodes().length === 1) {
      editor.setLayoutMode(node.id, node.layoutMode === 'NONE' ? 'VERTICAL' : 'NONE')
    } else if (editor.getSelectedNodes().length > 0) {
      runCommand('selection.wrapInAutoLayout')
    }
  }

  let opacityBuffer = ''
  let opacitySelectionKey = ''
  let opacityCoalesceKey = ''
  let opacityResetTimer: ReturnType<typeof setTimeout> | undefined

  function resetOpacityBuffer() {
    opacityBuffer = ''
    opacitySelectionKey = ''
    opacityCoalesceKey = ''
    clearTimeout(opacityResetTimer)
  }

  function opacityDigit(digit: string) {
    if (editor.state.selectedIds.size === 0) return
    const selectionKey = [...editor.state.selectedIds].sort().join('\0')
    if (selectionKey !== opacitySelectionKey) resetOpacityBuffer()
    if (!opacityBuffer) {
      opacitySelectionKey = selectionKey
      opacityCoalesceKey = randomHex()
    }
    opacityBuffer += digit
    if (opacityBuffer.length > 3) opacityBuffer = opacityBuffer.slice(-3)
    editor.setOpacity(opacityFromBuffer(opacityBuffer), opacityCoalesceKey)
    clearTimeout(opacityResetTimer)
    opacityResetTimer = setTimeout(resetOpacityBuffer, OPACITY_TYPING_WINDOW_MS)
  }

  return {
    smartDelete,
    smartHealDelete,
    confirmOrEditSelection,
    escapeOrDeselect,
    toggleAutoLayout,
    opacityDigit
  }
}
