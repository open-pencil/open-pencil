import { afterEach, describe, expect, test } from 'bun:test'

import { effectScope, ref, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createGuideInput, selectedTopLevelGuideFrameId } from '#vue/canvas/guides/input'
import type { DragState } from '#vue/shared/input/types'
const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function setup() {
  // Reactive as the app's, so the input follows the guides being hidden.
  const graph = new SceneGraph()
  const state = shallowReactive(createDefaultEditorState(graph.getPages()[0].id))
  const editor = createEditor({ graph, state })
  Object.assign(editor.state, { showRulers: true })
  let drag: DragState | null = null
  const cursors: Array<string | null> = []
  const scope = effectScope()
  cleanups.push(
    () => scope.stop(),
    () => editor.dispose()
  )
  const options: Parameters<typeof createGuideInput>[0] = {
    canvasRef: ref({ clientWidth: 500, clientHeight: 500 } as HTMLCanvasElement),
    editor,
    canvasToLocal: (cx, cy, scopeId) => {
      const owner = editor.graph.getNode(scopeId)
      return { lx: cx - (owner?.x ?? 0), ly: cy - (owner?.y ?? 0) }
    },
    setDrag: (next) => {
      drag = next
    },
    cancelGuideDrag: () => {
      if (drag?.type !== 'guide') return false
      drag = null
      return true
    },
    setCursor: (cursor) => {
      cursors.push(cursor)
    }
  }
  const input = expectDefined(
    scope.run(() => createGuideInput(options)),
    'guide input'
  )
  return { editor, input, getDrag: () => drag, cursors }
}

function unclaimedKey(code: 'Delete' | 'Backspace') {
  return asDouble<KeyboardEvent>({
    code,
    composedPath: () => [],
    preventDefault() {
      throw new Error(`A guide unexpectedly consumed ${code}`)
    }
  })
}

describe('guide canvas input', () => {
  test('a stale guide from another page cannot take Delete', async () => {
    const { editor, input } = setup()
    const ownerId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(ownerId, 'x', 12))
    await editor.switchPage(editor.graph.addPage('Elsewhere').id)
    editor.setSelectedGuide({ ownerId, guideId })
    expect(input.deleteSelected(unclaimedKey('Delete'))).toBe(false)
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([
      { id: guideId, axis: 'x', position: 12 }
    ])
  })

  test('Delete on a visible read-only guide is a no-op', () => {
    const { editor, input } = setup()
    const ownerId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(ownerId, 'y', 68))
    editor.setSelectedGuide({ ownerId, guideId })
    editor.setReadOnly(true)
    expect(input.deleteSelected(unclaimedKey('Delete'))).toBe(false)
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([
      { id: guideId, axis: 'y', position: 68 }
    ])
  })

  test('Delete after a page switch leaves the original guide alone', async () => {
    const { editor, input } = setup()
    const ownerId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(ownerId, 'y', 394))
    editor.setSelectedGuide({ ownerId, guideId })
    const next = editor.graph.addPage('Notes')
    await editor.switchPage(next.id)
    expect(editor.state.currentPageId).toBe(next.id)
    const deleted = input.deleteSelected(unclaimedKey('Delete'))
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([
      { id: guideId, axis: 'y', position: 394 }
    ])
    expect(deleted).toBe(false)
    expect(editor.state.guides.selected).toBeNull()
  })

  test('a page switch drops a guide drag in progress', async () => {
    const { editor, input, getDrag, cursors } = setup()
    const ownerId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(ownerId, 'x', 40))
    expect(input.tryStartExisting(40, 100)).toBe(true)
    const drag = getDrag()
    if (drag?.type !== 'guide') throw new Error('Expected guide drag')
    input.handleMove(drag, 80, 100, 80, 100)
    expect(editor.state.guides.preview).not.toBeNull()
    await editor.switchPage(editor.graph.addPage('Elsewhere').id)
    expect(getDrag()).toBeNull()
    expect(editor.state.guides.preview).toBeNull()
    expect(cursors.at(-1)).toBeNull()
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([
      { id: guideId, axis: 'x', position: 40 }
    ])
  })

  test('a page switch clears the cursor of a hovered guide', async () => {
    const { editor, input, cursors } = setup()
    editor.addGuide(editor.state.currentPageId, 'x', 40)
    expect(input.updateHover(40, 100)).toBe('ew-resize')
    await editor.switchPage(editor.graph.addPage('Elsewhere').id)
    expect(editor.state.guides.hovered).toBeNull()
    expect(cursors).toEqual([null])
  })

  test('selecting a layer retires a guide before Backspace can remove it', () => {
    const { editor, input } = setup()
    const ownerId = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', ownerId)
    const guideId = expectDefined(editor.addGuide(frame.id, 'x', 23))
    editor.setSelectedGuide({ ownerId: frame.id, guideId })
    editor.select([frame.id])
    const deleted = input.deleteSelected(unclaimedKey('Backspace'))
    expect(frame.guides).toEqual([{ id: guideId, axis: 'x', position: 23 }])
    expect(deleted).toBe(false)
    expect(editor.state.guides.selected).toBeNull()
  })

  test('Delete still removes the selected guide on this page and undo restores it', () => {
    const { editor, input } = setup()
    const ownerId = editor.state.currentPageId
    const guideId = expectDefined(editor.addGuide(ownerId, 'y', 48))
    editor.setSelectedGuide({ ownerId, guideId })
    let prevented = false
    const event = asDouble<KeyboardEvent>({
      code: 'Delete',
      composedPath: () => [],
      preventDefault: () => {
        prevented = true
      }
    })
    expect(input.deleteSelected(event)).toBe(true)
    expect(prevented).toBe(true)
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([])
    editor.undoAction()
    expect(editor.graph.getNode(ownerId)?.guides).toEqual([
      { id: guideId, axis: 'y', position: 48 }
    ])
  })

  test('does not create a guide from a ruler click without movement', () => {
    const { editor, input, getDrag } = setup()
    expect(input.tryStartFromRuler(100, 5, 100, 5)).toBe(true)
    const drag = getDrag()
    expect(drag?.type).toBe('guide')
    if (drag?.type === 'guide') input.finish(drag)
    expect(editor.graph.getNode(editor.state.currentPageId)?.guides).toEqual([])
  })

  test('publishes live preview after the drag threshold and commits on release', () => {
    const { editor, input, getDrag } = setup()
    input.tryStartFromRuler(100, 5, 100, 5)
    const drag = getDrag()
    if (drag?.type !== 'guide') throw new Error('Expected guide drag')

    input.handleMove(drag, 100, 40, 100, 40)
    expect(editor.state.guides.preview).toMatchObject({ axis: 'y', position: 40 })
    expect(editor.graph.getNode(editor.state.currentPageId)?.guides).toEqual([])

    input.finish(drag)
    expect(editor.graph.getNode(editor.state.currentPageId)?.guides[0]).toMatchObject({
      axis: 'y',
      position: 40
    })
  })

  test('Option-drag duplicates an existing guide and preserves the source', () => {
    const { editor, input, getDrag } = setup()
    const pageId = editor.state.currentPageId
    const sourceId = expectDefined(editor.addGuide(pageId, 'x', 40), 'source guide id')
    editor.undo.clear()

    expect(input.tryStartExisting(40, 100, true)).toBe(true)
    const drag = getDrag()
    if (drag?.type !== 'guide') throw new Error('Expected guide drag')
    input.handleMove(drag, 80, 100, 80, 100)
    expect(editor.state.guides.preview?.source).toBeUndefined()
    input.finish(drag)

    const guides = editor.graph.getNode(pageId)?.guides ?? []
    expect(guides).toHaveLength(2)
    expect(guides).toContainEqual({ id: sourceId, axis: 'x', position: 40 })
    expect(guides.some((guide) => guide.id !== sourceId && guide.position === 80)).toBe(true)
  })

  test('discarding an Option-drag on the ruler preserves the source guide', () => {
    const { editor, input, getDrag } = setup()
    const pageId = editor.state.currentPageId
    const sourceId = expectDefined(editor.addGuide(pageId, 'x', 40), 'source guide id')
    input.tryStartExisting(40, 100, true)
    const drag = getDrag()
    if (drag?.type !== 'guide') throw new Error('Expected guide drag')
    input.handleMove(drag, 5, 100, 5, 100)
    input.finish(drag)
    expect(editor.graph.getNode(pageId)?.guides).toEqual([
      { id: sourceId, axis: 'x', position: 40 }
    ])
  })

  test('keeps a selected top-level frame as owner over nested frame content', () => {
    const { editor, input, getDrag } = setup()
    const pageId = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', pageId, {
      x: 100,
      y: 100,
      width: 300,
      height: 200
    })
    const nested = editor.graph.createNode('FRAME', frame.id, {
      x: 40,
      y: 30,
      width: 100,
      height: 80
    })
    editor.graph.hitTestDeep = () => nested
    editor.select([frame.id])
    input.tryStartFromRuler(100, 5, 100, 5)
    const drag = getDrag()
    if (drag?.type !== 'guide') throw new Error('Expected guide drag')
    const selectedFrameId = selectedTopLevelGuideFrameId(editor)
    expect(selectedFrameId).toBe(frame.id)

    input.handleMove(drag, 200, 200, 200, 200, {
      frameId: selectedFrameId ?? '',
      deep: false
    })
    expect(drag.ownerId).toBe(frame.id)
    expect(drag.position).toBe(100)
    expect(editor.state.guides.preview?.ownerId).toBe(frame.id)
    input.finish(drag)
    expect(editor.graph.getNode(frame.id)?.guides).toHaveLength(1)
    expect(editor.graph.getNode(nested.id)?.guides).toEqual([])
  })

  test('hidden guides take neither pointer input nor Delete, even with a stale selection', () => {
    const { editor, input } = setup()
    const page = editor.state.currentPageId
    const id = expectDefined(editor.addGuide(page, 'x', 64))
    editor.setSelectedGuide({ ownerId: page, guideId: id })
    editor.state.showGuides = false
    expect(input.updateHover(64, 80)).toBeNull()
    expect(input.tryStartExisting(64, 80)).toBe(false)
    expect(input.tryStartFromRuler(80, 5, 80, 5)).toBe(false)
    expect(input.deleteSelected(asDouble<KeyboardEvent>({ code: 'Delete' }))).toBe(false)
    expect(editor.graph.getNode(page)?.guides).toEqual([{ id, axis: 'x', position: 64 }])
  })

  test('hiding guides clears the cursor a ruler hover offers', () => {
    const { editor, input, cursors } = setup()
    expect(input.updateHover(100, 5)).toBe('ns-resize')
    editor.state.showGuides = false
    expect(cursors).toEqual([null])
  })

  test('ruler hover takes precedence over an intersecting existing guide', () => {
    const { editor, input } = setup()
    editor.addGuide(editor.state.currentPageId, 'x', 100)
    expect(input.updateHover(100, 5)).toBe('ns-resize')
    expect(editor.state.guides.hovered).toBeNull()
  })
})
