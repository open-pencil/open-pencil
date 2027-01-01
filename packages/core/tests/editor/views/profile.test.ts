import { describe, expect, test } from 'bun:test'

import {
  BOARD_TOOL_SHORTCUTS,
  createDefaultEditorState,
  createDocumentGraph,
  createEditor,
  resolveEditorProfile,
  TOOL_SHORTCUTS
} from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

describe('canvas view profiles', () => {
  test('an editing canvas takes every tool and shortcut and draws its chrome', () => {
    const editor = createEditor()
    expect(resolveEditorProfile(editor.state)).toEqual({
      pointer: 'tools',
      shortcuts: 'all',
      editChrome: true,
      live: null,
      panels: true,
      leaveTo: null,
      presentation: null,
      edits: true,
      tools: null,
      pathEdits: 'all',
      layerEdits: 'all',
      toolKeys: TOOL_SHORTCUTS,
      snapGrid: 1,
      dotGrid: null,
      pixelGrid: true,
      framesOpen: true,
      sectionTitles: 'fill',
      lint: true,
      rulers: true,
      filmstrip: false,
      minimap: true,
      panelsOpen: true,
      quickAddHandles: false,
      sizeLabels: true,
      rotationHandle: true
    })
  })

  test('a preview only pans, keeps view shortcuts, and runs its controls live', () => {
    const editor = createEditor()
    editor.startPlay()
    expect(resolveEditorProfile(editor.state)).toEqual({
      pointer: 'pan',
      shortcuts: 'view',
      editChrome: false,
      live: {
        revision: 0,
        motion: { startedAt: expect.any(Number), pausedAt: null, started: false }
      },
      panels: false,
      leaveTo: { id: 'edit' },
      presentation: null,
      edits: true,
      tools: null,
      pathEdits: 'all',
      layerEdits: 'all',
      toolKeys: TOOL_SHORTCUTS,
      snapGrid: 1,
      dotGrid: null,
      pixelGrid: true,
      framesOpen: true,
      sectionTitles: 'fill',
      lint: true,
      rulers: true,
      filmstrip: false,
      minimap: true,
      panelsOpen: true,
      quickAddHandles: false,
      sizeLabels: true,
      rotationHandle: true
    })
  })

  test('resetting a preview starts its live run afresh, every timeline played from its start', () => {
    const editor = createEditor()
    editor.startPlay()
    editor.resetPlay()
    expect(resolveEditorProfile(editor.state).live).toMatchObject({
      revision: 1,
      motion: { pausedAt: null, started: true }
    })
  })

  test('leaving a preview returns to editing; an editing canvas has nothing to leave', () => {
    const editor = createEditor()
    expect(editor.leaveCanvasView()).toBe(false)
    editor.startPlay()
    expect(editor.leaveCanvasView()).toBe(true)
    expect(editor.state.canvasView).toEqual({ id: 'edit' })
  })

  test('a read-only document can still preview and leave it', () => {
    const editor = createEditor()
    editor.setReadOnly(true)
    editor.startPlay()
    expect(editor.leaveCanvasView()).toBe(true)
  })
})

describe('host restrictions', () => {
  test('a read-only document offers no edits and keeps Move, Hand, and Zoom in every view', () => {
    const editor = createEditor()
    editor.setReadOnly(true)
    const editing = resolveEditorProfile(editor.state)
    expect([editing.edits, editing.tools && [...editing.tools]]).toEqual([
      false,
      ['SELECT', 'HAND', 'ZOOM']
    ])
    editor.startPlay()
    const previewing = resolveEditorProfile(editor.state)
    expect([previewing.edits, previewing.pointer, previewing.live?.revision]).toEqual([
      false,
      'pan',
      0
    ])
    expect(previewing.tools && [...previewing.tools]).toEqual(['SELECT', 'HAND', 'ZOOM'])
  })

  test('going read-only drops a tool it does not offer, and refuses picking one', () => {
    const editor = createEditor()
    editor.setTool('RECTANGLE')
    editor.setReadOnly(true)
    expect(editor.state.activeTool).toBe('SELECT')
    editor.setTool('FRAME')
    expect(editor.state.activeTool).toBe('SELECT')
    editor.setTool('HAND')
    expect(editor.state.activeTool).toBe('HAND')
  })

  test('lifting the restriction gives the view its own profile back', () => {
    const editor = createEditor()
    editor.setReadOnly(true)
    editor.setReadOnly(false)
    expect(resolveEditorProfile(editor.state)).toMatchObject({ edits: true, tools: null })
  })
})

describe('document kinds', () => {
  test("a board offers FigJam's tools and keys and snaps to its 16-unit grid", () => {
    const editor = createEditor()
    editor.setDocumentKind('board')
    const profile = resolveEditorProfile(editor.state)
    expect(profile.tools && [...profile.tools]).toEqual([
      'SELECT',
      'HAND',
      'ZOOM',
      'STICKY',
      'SHAPE_WITH_TEXT',
      'CONNECTOR',
      'SECTION',
      'TEXT',
      'COMMENT'
    ])
    expect([profile.toolKeys, profile.snapGrid]).toEqual([BOARD_TOOL_SHORTCUTS, 16])
    // FigJam draws its dots every 16 units and has no pixel grid.
    const { dotGrid, pixelGrid, framesOpen, lint, rulers, panelsOpen, quickAddHandles } = profile
    expect([dotGrid, pixelGrid, framesOpen, lint, rulers, panelsOpen, quickAddHandles]).toEqual([
      16,
      false,
      false,
      false,
      false,
      false,
      true
    ])
    // FigJam shows no size under a selection, and turns layers from their corners only.
    expect([profile.sizeLabels, profile.rotationHandle]).toEqual([false, false])
    // FigJam colours a section's title from its outline.
    expect(profile.sectionTitles).toBe('outline')
  })

  test('a deck moves slide by slide from its filmstrip, without a minimap', () => {
    const editor = createEditor()
    editor.setDocumentKind('slides')
    const { filmstrip, minimap } = resolveEditorProfile(editor.state)
    expect([filmstrip, minimap]).toEqual([true, false])
  })

  test('becoming a board drops a design tool, and refuses picking one', () => {
    const editor = createEditor()
    editor.setTool('RECTANGLE')
    editor.setDocumentKind('board')
    expect(editor.state.activeTool).toBe('SELECT')
    editor.setTool('PEN')
    expect(editor.state.activeTool).toBe('SELECT')
    editor.setTool('STICKY')
    expect(editor.state.activeTool).toBe('STICKY')
  })

  test('the kind belongs to the document, so a replaced graph brings its own', () => {
    const editor = createEditor()
    editor.setDocumentKind('board')
    expect(editor.graph.documentKind).toBe('board')
    editor.replaceGraph(new SceneGraph())
    expect(editor.state.documentKind).toBe('design')
  })

  test('a board opened or swapped in with a design tool active gives way to Move', () => {
    const state = createDefaultEditorState(new SceneGraph().getPages()[0].id)
    state.activeTool = 'RECTANGLE'
    const opened = createEditor({ graph: createDocumentGraph('board', 'light'), state })
    expect(opened.state.activeTool).toBe('SELECT')

    const editor = createEditor()
    editor.setTool('PEN')
    editor.replaceGraph(createDocumentGraph('board', 'light'))
    expect(editor.state.activeTool).toBe('SELECT')
  })

  test('a read-only board keeps only Move, Hand, and Zoom of its tools', () => {
    const editor = createEditor()
    editor.setDocumentKind('board')
    editor.setReadOnly(true)
    const profile = resolveEditorProfile(editor.state)
    expect([
      profile.edits,
      profile.tools && [...profile.tools],
      profile.snapGrid,
      profile.quickAddHandles
    ]).toEqual([false, ['SELECT', 'HAND', 'ZOOM'], 16, false])
  })

  test('a host that offers some tools leaves only those, and the tool in use gives way to Move', () => {
    const editor = createEditor()
    editor.setTool('PEN')
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    expect([...(resolveEditorProfile(editor.state).tools ?? [])]).toEqual(['SELECT', 'HAND'])
    expect(editor.state.activeTool).toBe('SELECT')
    editor.setTool('RECTANGLE')
    expect(editor.state.activeTool).toBe('SELECT')
    expect(resolveEditorProfile(editor.state).toolKeys).toEqual({ V: 'SELECT', H: 'HAND' })
  })

  test('a pen path in progress is kept when the host stops offering the pen', () => {
    const editor = createEditor()
    editor.setTool('PEN')
    editor.penAddVertex(0, 0)
    editor.penAddVertex(100, 0)
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
    expect(editor.state.penState).toBeNull()
    expect(editor.state.activeTool).toBe('SELECT')
    const drawn = editor.graph.getChildren(editor.state.currentPageId)
    expect(drawn.map((node) => node.type)).toEqual(['VECTOR'])
  })

  test("a host's tools only narrow a board's, and read-only narrows them further", () => {
    const editor = createEditor()
    editor.setDocumentKind('board')
    editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND', 'RECTANGLE', 'STICKY']) })
    expect([...(resolveEditorProfile(editor.state).tools ?? [])].toSorted()).toEqual([
      'HAND',
      'SELECT',
      'STICKY'
    ])
    expect(resolveEditorProfile(editor.state).quickAddHandles).toBe(false)
    editor.setReadOnly(true)
    expect([...(resolveEditorProfile(editor.state).tools ?? [])].toSorted()).toEqual([
      'HAND',
      'SELECT'
    ])
  })

  test('a host can let paths change only by their handles, and give them back whole', () => {
    const editor = createEditor()
    editor.setHostRestrictions({ pathEdits: 'handles' })
    expect(resolveEditorProfile(editor.state).pathEdits).toBe('handles')
    editor.setHostRestrictions({ tools: new Set(['SELECT']) })
    expect(resolveEditorProfile(editor.state).pathEdits).toBe('handles')
    editor.setHostRestrictions({ pathEdits: 'all', tools: null })
    expect(resolveEditorProfile(editor.state)).toMatchObject({ pathEdits: 'all', tools: null })
  })
})
