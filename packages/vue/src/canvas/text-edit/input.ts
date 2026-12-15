import { getNodeEditCapability, resolveEditorProfile, type Editor } from '@open-pencil/core'
import { LAYER_HIT_PAD } from '@open-pencil/core/constants'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  embedsLayer,
  generatedFrameKind,
  generatedFrameOwner,
  generatedFrameText,
  inspectedFrame,
  isGeneratedFrame
} from '@open-pencil/scene-graph/generated'
import { maxOf } from '@open-pencil/std/arrays'

import type { CanvasLabelKind } from '#vue/canvas/labels/edit'
import { canvasToLocalPoint } from '#vue/shared/input/geometry'
import { enterImageCrop } from '#vue/shared/input/image-crop/mode'
import type { DragState } from '#vue/shared/input/types'

type GetCoords = (e: MouseEvent) => { cx: number; cy: number }
type HitTest = (cx: number, cy: number, deep: boolean) => SceneNode | null
type SetDrag = (drag: DragState) => void

type TextEditInputOptions = {
  editor: Editor
  getCoords: GetCoords
  hitTestLayer: HitTest
  hitTestSectionTitle: (cx: number, cy: number) => SceneNode | null
  hitTestComponentLabel: (cx: number, cy: number) => SceneNode | null
  hitTestFrameTitle: (cx: number, cy: number) => SceneNode | null
  getClickCount: () => number
  onEditCanvasLabel?: (kind: CanvasLabelKind, node: SceneNode) => void
  setDrag: SetDrag
}

/** How far left of its text a hung checklist box can reach, in ems: an indent and the box's half. */
const HANGING_REACH_EMS = 1.5

export function createTextEditInput(options: TextEditInputOptions) {
  const {
    editor,
    getCoords,
    hitTestLayer,
    hitTestSectionTitle,
    hitTestComponentLabel,
    hitTestFrameTitle,
    getClickCount,
    onEditCanvasLabel,
    setDrag
  } = options

  function handleTextEditClick(cx: number, cy: number, shiftKey: boolean): boolean {
    const textEd = editor.textEditor
    const editNode = editor.state.editingTextId
      ? editor.graph.getNode(editor.state.editingTextId)
      : null
    if (!textEd || !editNode) {
      editor.commitTextEdit()
      return false
    }
    // The click in the text's own space, which its layout and a rotated text's lines use.
    const { lx: localX, ly: localY } = canvasToLocalPoint(cx, cy, editNode.id, editor)
    if (localX < 0 || localY < 0 || localX > editNode.width || localY > editNode.height) {
      return clickOutsideEditedText(editNode, cx, cy, shiftKey)
    }
    if (!shiftKey && ticksChecklistBox(editNode, localX, localY)) return true
    if (getClickCount() >= 3) {
      textEd.selectAll()
    } else if (getClickCount() === 2) {
      textEd.selectWordAt(localX, localY)
    } else {
      textEd.setCursorAt(localX, localY, shiftKey)
      setDrag({ type: 'text-select', startX: cx, startY: cy })
    }
    editor.textSelectionChanged()
    return true
  }

  /**
   * Starts editing `hit` as Figma does: a double-click selects all of its text, a click on it
   * while another text is edited puts the caret where the click landed.
   */
  function startTextEditingAt(
    hit: SceneNode,
    cx: number,
    cy: number,
    selection: 'all' | 'caret' = 'all'
  ) {
    editTextOf(hit.id, hit, cx, cy, selection)
  }

  /**
   * Edits a generated frame's text: a sticky note's body or a connector's label with all of it
   * selected, as FigJam does, or the spec block `sublayer` sits in with the caret at the click.
   */
  /**
   * A click outside the text being typed into: typing ends, and the click ticks a box it lands
   * on, as when nothing is typed into, or types into the spec block or text it lands in.
   */
  function clickOutsideEditedText(
    editNode: SceneNode,
    cx: number,
    cy: number,
    shiftKey: boolean
  ): boolean {
    editor.commitTextEdit()
    if (!shiftKey && tickChecklistBoxAt(cx, cy)) return true
    const hit = hitTestLayer(cx, cy, true)
    // Another block of a spec is typed into where the click landed, the spec staying selected.
    const owner = hit && generatedFrameOwner(editor.graph, hit)
    if (hit && owner && generatedFrameKind(owner)?.textSelection === 'caret') {
      startGeneratedTextEditing(owner, hit, cx, cy)
      return editor.state.editingTextId !== null
    }
    if (hit?.type === 'TEXT' && hit.id !== editNode.id) {
      startTextEditingAt(hit, cx, cy, 'caret')
      return true
    }
    return false
  }

  /**
   * Whether a click lands on a checklist item's box in `text` at its own `x, y`, which ticks it,
   * the caret staying where it was; each click of a quick run ticks it again.
   */
  function ticksChecklistBox(text: SceneNode, x: number, y: number): boolean {
    const box = editor.textEditor?.checklistBoxAt(x, y) ?? null
    return box !== null && editor.toggleChecklistItem(text.id, box)
  }

  function startGeneratedTextEditing(
    frame: SceneNode,
    sublayer: SceneNode,
    cx: number,
    cy: number
  ) {
    const body = generatedFrameText(editor.graph, frame, sublayer)
    if (!body) return
    editTextOf(frame.id, body, cx, cy, generatedFrameKind(frame)?.textSelection ?? 'all')
  }

  /**
   * Selects `selectedId` and edits `text`, all of it selected or the caret where the click
   * landed: the text itself, or a generated frame's that stays selected while its text is edited.
   */
  function editTextOf(
    selectedId: string,
    text: SceneNode,
    cx: number,
    cy: number,
    selection: 'all' | 'caret'
  ) {
    editor.select([selectedId])
    editor.startTextEditing(text.id)
    // Text the editor refuses, such as path text without its font, stays selected only.
    if (editor.state.editingTextId !== text.id) return
    const textEd = editor.textEditor
    if (!textEd) return
    if (selection === 'caret') {
      const { lx, ly } = canvasToLocalPoint(cx, cy, text.id, editor)
      textEd.setCursorAt(lx, ly, false)
    } else {
      textEd.selectAll()
    }
    editor.textSelectionChanged()
  }

  function getContainerDescendantHit(
    containerId: string,
    cx: number,
    cy: number
  ): SceneNode | null {
    // Double-clicking goes one level into the container, as in Figma, taking a click as near a
    // layer as a press does: thin strokes are hit within the same few screen pixels.
    const pad = LAYER_HIT_PAD / (editor.renderer?.zoom ?? editor.state.zoom)
    const hit = editor.graph.hitTestSelectable(cx, cy, containerId, new Set(), { pad })
    if (hit) return hit
    return editor.graph.isPointInNode(containerId, cx, cy)
      ? (editor.graph.getNode(containerId) ?? null)
      : null
  }

  /**
   * Double-clicking the name above a section, frame or component renames it in place and keeps
   * it selected, as in Figma. A locked layer or a library's read-only component keeps its name.
   */
  function startLabelRename(cx: number, cy: number): boolean {
    const labels: [CanvasLabelKind, SceneNode | null][] = [
      ['section-title', hitTestSectionTitle(cx, cy)],
      ['component-label', hitTestComponentLabel(cx, cy)],
      ['frame-title', hitTestFrameTitle(cx, cy)]
    ]
    for (const [kind, node] of labels) {
      if (!node) continue
      editor.select([node.id])
      if (!node.locked && getNodeEditCapability(editor.graph, node.id).editable)
        onEditCanvasLabel?.(kind, node)
      return true
    }
    return false
  }

  function handleContainerDoubleClick(
    selectedId: string | undefined,
    cx: number,
    cy: number
  ): boolean {
    const selectedNode = selectedId ? editor.graph.getNode(selectedId) : undefined
    if (!selectedNode || !selectedId || selectedNode.locked) return false
    const generated = isGeneratedFrame(selectedNode)
    if (!generated && !editor.graph.isContainer(selectedId)) return false
    const hit = getContainerDescendantHit(selectedId, cx, cy)
    // A generated frame is gone into only at a layer it embeds, such as a spec's instance; the
    // sublayers it draws are edited through it, unless it lets them be read.
    const reads = generatedFrameKind(selectedNode)?.inspects === true
    if (generated && !reads && !(hit?.parentId === selectedId && embedsLayer(selectedNode, hit)))
      return false
    editor.enterContainer(selectedId)
    // A text one level down is selected first; the next double-click edits it, as in Figma.
    if (hit) editor.select([hit.id])
    else editor.clearSelection()
    return true
  }

  /** Crops the topmost shown image of the selected layer a double-click lands on. */
  function enterSelectedImageCrop(hit: SceneNode | null, selectedId: string | undefined): boolean {
    // A text or a vector is edited itself, whatever fills it, as in Figma.
    if (!hit || hit.id !== selectedId || hit.type === 'TEXT' || hit.type === 'VECTOR') return false
    if (isGeneratedFrame(hit)) return false
    for (const paint of ['strokes', 'fills'] as const) {
      const index = hit[paint].findLastIndex(
        ({ type, visible, opacity }) => type === 'IMAGE' && visible && opacity > 0
      )
      if (index !== -1) return enterImageCrop(editor, hit.id, paint, index)
    }
    return false
  }

  /**
   * The press of a run's second click or later: one level deeper, as a double-click goes in
   * Figma. The third click on, `rapid`, goes a level deeper too but stops at a text: editing it
   * takes a double-click.
   */
  function pressDeeper(e: MouseEvent, rapid = false) {
    if (editor.state.editingTextId) return

    const { cx, cy } = getCoords(e)
    const readOnly = resolveEditorProfile(editor.state).layerEdits !== 'all'
    if (!readOnly && startLabelRename(cx, cy)) return

    const selectedId =
      editor.state.selectedIds.size === 1 ? [...editor.state.selectedIds][0] : undefined
    const found = hitTestLayer(cx, cy, true)
    const hit = found ? (generatedFrameOwner(editor.graph, found) ?? found) : null
    if (!readOnly && enterSelectedImageCrop(hit, selectedId)) return
    if (handleContainerDoubleClick(selectedId, cx, cy)) return

    if (!found) return
    // A layer a generated frame drew to be read is selected, never typed into.
    if (inspectedFrame(editor.graph, found)) {
      editor.select([found.id])
      return
    }
    // A generated frame's sublayers are edited through the frame.
    if (!hit) return
    // A read-only document selects what a double-click would edit, as Figma does.
    if (readOnly) {
      editor.select([hit.id])
      return
    }

    if (hit.type === 'TEXT') {
      // The selected text is edited; a text reached by this click is selected first.
      if (rapid || selectedId !== hit.id) editor.select([hit.id])
      else startTextEditingAt(hit, cx, cy)
      return
    }

    if (hit.type === 'VECTOR') {
      editor.enterNodeEditMode(hit.id)
      return
    }

    if (generatedFrameText(editor.graph, hit, found)) {
      startGeneratedTextEditing(hit, found, cx, cy)
      return
    }

    editor.select([hit.id])
  }

  /**
   * Whether a press at canvas `cx, cy` lands on the checklist box of a text that can change,
   * which ticks it as a checkbox would, the selection staying as it was. Text a library defines,
   * or a locked one, keeps its ticks.
   */
  function tickChecklistBoxAt(cx: number, cy: number): boolean {
    const hit = hitTestLayer(cx, cy, true)
    // A box hung outside its text may lie over another layer, a text without boxes included.
    const texts = [...(hit?.type === 'TEXT' ? [hit] : []), ...hangingChecklists()]
    for (const text of texts) {
      if (text.locked || !getNodeEditCapability(editor.graph, text.id).editable) continue
      const { lx, ly } = canvasToLocalPoint(cx, cy, text.id, editor)
      if (text !== hit && !inHangingStrip(text, lx, ly)) continue
      const box = editor.checklistBoxAt(text.id, lx, ly)
      if (box !== null) return editor.toggleChecklistItem(text.id, box)
    }
    return false
  }

  /**
   * Whether a point in a text's own space lies where its hung boxes can: in the strip an indent
   * wide left of its lines, at its largest size, the depth of the text.
   */
  function inHangingStrip(text: SceneNode, x: number, y: number): boolean {
    const em = maxOf([text.fontSize, ...text.styleRuns.map((run) => run.style.fontSize ?? 0)])
    return x < 0 && x >= -em * HANGING_REACH_EMS && y >= 0 && y <= text.height
  }

  /**
   * The page's shown texts whose checklist hangs its boxes outside the text, where a press on a
   * box hits no text or another one.
   */
  function hangingChecklists(): SceneNode[] {
    const page = editor.state.currentPageId
    return [...editor.graph.getAllNodes()].filter(
      (node) =>
        node.type === 'TEXT' &&
        node.hangingList &&
        node.textParagraphs.some((paragraph) => paragraph.listType === 'CHECKLIST') &&
        editor.graph.isDescendant(node.id, page) &&
        // A text a hidden layer holds is hidden too.
        !editor.graph.closest(node.id, (layer) => !layer.visible)
    )
  }

  return { handleTextEditClick, pressDeeper, tickChecklistBoxAt }
}
