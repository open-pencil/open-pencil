import { pickBy } from 'es-toolkit'

import type { DocumentKind } from '@open-pencil/scene-graph'

import { BOARD_GRID } from '#core/constants'
import {
  BOARD_TOOL_SHORTCUTS,
  BOARD_TOOLS,
  DECK_TOOL_SHORTCUTS,
  PIXEL_TOOL_SHORTCUTS,
  PIXEL_TOOLS,
  TOOL_SHORTCUTS
} from '#core/editor/tool-registry'
import type { Tool } from '#core/editor/types'
import type { PlayerScene } from '#core/present/player'

import {
  LAYER_EDIT_LEVELS,
  PATH_EDIT_LEVELS,
  type CanvasView,
  type EditorProfile,
  type EditorProfileInputs,
  type EditorRestrictions,
  type PreviewMotion
} from './types'

export const EDIT_VIEW: CanvasView = { id: 'edit' }

/** A host that takes nothing away: the document's kind and the view decide everything. */
export const NO_HOST_RESTRICTIONS: EditorRestrictions = {
  readOnly: false,
  tools: null,
  pathEdits: 'all',
  layerEdits: 'all'
}

/**
 * The tools a read-only document keeps, as Figma's toolbar shows while a version is viewed, and
 * the zoom a held Z gives, which only moves the view.
 */
export const READ_ONLY_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['SELECT', 'HAND', 'ZOOM'])

/** What the document's kind decides: its tools and keys, its grids, and how deep a click goes. */
type DocumentBehaviour = Pick<
  EditorProfile,
  | 'edits'
  | 'tools'
  | 'pathEdits'
  | 'layerEdits'
  | 'toolKeys'
  | 'snapGrid'
  | 'dotGrid'
  | 'pixelGrid'
  | 'sharpZoom'
  | 'transparencyChecks'
  | 'timelineDocked'
  | 'framesOpen'
  | 'sectionTitles'
  | 'lint'
  | 'rulers'
  | 'filmstrip'
  | 'minimap'
  | 'panelsOpen'
>

/** What the canvas's view decides: how the pointer, keys, chrome, and panels behave. */
type ViewBehaviour = Omit<EditorProfile, keyof DocumentBehaviour>

const DESIGN_BEHAVIOUR: DocumentBehaviour = {
  edits: true,
  tools: null,
  pathEdits: 'all',
  layerEdits: 'all',
  toolKeys: TOOL_SHORTCUTS,
  snapGrid: 1,
  dotGrid: null,
  pixelGrid: true,
  sharpZoom: false,
  transparencyChecks: false,
  timelineDocked: false,
  framesOpen: true,
  sectionTitles: 'fill',
  lint: true,
  rulers: true,
  filmstrip: false,
  minimap: true,
  panelsOpen: true
}

const DOCUMENT_BEHAVIOURS: Readonly<Record<DocumentKind, DocumentBehaviour>> = {
  design: DESIGN_BEHAVIOUR,
  // A slide is drawn with everything a design is.
  slides: { ...DESIGN_BEHAVIOUR, toolKeys: DECK_TOOL_SHORTCUTS, filmstrip: true, minimap: false },
  // A sprite's layers move, hide, lock, and restyle as a design's do; it has no lint or minimap,
  // stays sharp through a zoom, and keeps its frames' timeline open.
  pixel: {
    ...DESIGN_BEHAVIOUR,
    tools: PIXEL_TOOLS,
    toolKeys: PIXEL_TOOL_SHORTCUTS,
    lint: false,
    minimap: false,
    sharpZoom: true,
    transparencyChecks: true,
    timelineDocked: true
  },
  board: {
    edits: true,
    tools: BOARD_TOOLS,
    pathEdits: 'all',
    layerEdits: 'all',
    toolKeys: BOARD_TOOL_SHORTCUTS,
    snapGrid: BOARD_GRID,
    dotGrid: BOARD_GRID,
    pixelGrid: false,
    sharpZoom: false,
    transparencyChecks: false,
    timelineDocked: false,
    framesOpen: false,
    sectionTitles: 'outline',
    lint: false,
    rulers: false,
    filmstrip: false,
    minimap: true,
    panelsOpen: false
  }
}

const EDIT_BEHAVIOUR: ViewBehaviour = {
  pointer: 'tools',
  shortcuts: 'all',
  editChrome: true,
  live: null,
  panels: true,
  leaveTo: null,
  presentation: null
}

/** A preview runs the design: the canvas only pans, and its controls take the pointer. */
function playBehaviour(revision: number, motion: PreviewMotion): ViewBehaviour {
  return {
    pointer: 'pan',
    shortcuts: 'view',
    editChrome: false,
    live: { revision, motion },
    panels: false,
    leaveTo: EDIT_VIEW,
    presentation: null
  }
}

/** A presentation shows the deck alone, as `scene` gives it: no tools, no chrome, no edits. */
function presentBehaviour(scene: () => PlayerScene): ViewBehaviour {
  return {
    pointer: 'pan',
    shortcuts: 'view',
    editChrome: false,
    live: null,
    panels: false,
    leaveTo: EDIT_VIEW,
    presentation: scene
  }
}

function viewBehaviour(view: CanvasView): ViewBehaviour {
  if (view.id === 'play') return playBehaviour(view.revision, view.motion)
  return view.id === 'present' ? presentBehaviour(view.scene) : EDIT_BEHAVIOUR
}

/** The tools both offer; null offers every tool. */
function commonTools(
  a: ReadonlySet<Tool> | null,
  b: ReadonlySet<Tool> | null
): ReadonlySet<Tool> | null {
  if (!a) return b
  if (!b) return a
  return new Set([...a].filter((tool) => b.has(tool)))
}

/** Narrows a profile by the host's restrictions; a restriction only ever takes away. */
function restrict(profile: EditorProfile, restrictions: EditorRestrictions): EditorProfile {
  let tools = commonTools(profile.tools, restrictions.tools)
  if (restrictions.readOnly) tools = commonTools(tools, READ_ONLY_TOOLS)
  return {
    ...profile,
    edits: profile.edits && !restrictions.readOnly,
    tools,
    // A key whose tool is taken away picks nothing.
    toolKeys: tools
      ? pickBy(profile.toolKeys, (tool) => !!tool && tools.has(tool))
      : profile.toolKeys,
    pathEdits: narrower(PATH_EDIT_LEVELS, profile.pathEdits, restrictions.pathEdits),
    layerEdits: restrictions.readOnly
      ? 'none'
      : narrower(LAYER_EDIT_LEVELS, profile.layerEdits, restrictions.layerEdits)
  }
}

/** The narrower of two levels of a restriction, whose levels are listed widest first. */
function narrower<L extends string>(levels: readonly L[], a: L, b: L): L {
  return levels.indexOf(a) > levels.indexOf(b) ? a : b
}

/**
 * The profile a canvas behaves by: what its document is for, then the view it shows, narrowed by
 * the host's restrictions. Pass the pane's own state, since each pane shows its own view.
 */
export function resolveEditorProfile(state: EditorProfileInputs): EditorProfile {
  const profile = { ...DOCUMENT_BEHAVIOURS[state.documentKind], ...viewBehaviour(state.canvasView) }
  return restrict(profile, state.hostRestrictions)
}

/**
 * The tool, if the profile offers it, or Move: a tool the profile stops offering, as when a
 * document opens as a board, turns into one, or goes read-only, gives way to Move.
 */
export function offeredTool(state: EditorProfileInputs, tool: Tool): Tool {
  const { tools } = resolveEditorProfile(state)
  return !tools || tools.has(tool) ? tool : 'SELECT'
}
