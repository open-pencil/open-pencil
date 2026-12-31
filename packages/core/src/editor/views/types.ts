import type { EditorState, Tool } from '#core/editor/types'
import type { PlayerScene } from '#core/present/player'

/**
 * How much of a path vector edit mode may change, widest first: anything, or only the handles of
 * its points, which keep their places and connections. A host that lets players reshape curves
 * but not redraw them, as a lettering game does, offers handles only.
 */
export const PATH_EDIT_LEVELS = ['all', 'handles'] as const
export type PathEdits = (typeof PATH_EDIT_LEVELS)[number]

/**
 * Whether layers may change, widest first: anything; only where they are, so layers move within
 * their parents and nothing is resized, rotated, restyled, renamed, added, or deleted, as a game
 * whose pieces are dragged into place offers; or none of them, while vector edit mode still
 * reshapes a path as far as `PathEdits` lets it, as a lettering game that hands the player one
 * path offers.
 */
export const LAYER_EDIT_LEVELS = ['all', 'move', 'none'] as const
export type LayerEdits = (typeof LAYER_EDIT_LEVELS)[number]

/**
 * What the host takes away from every view, whatever the canvas shows. A restriction only ever
 * takes away from what the document's kind and the view offer. Each edit restriction is a level
 * from a list ordered widest first: `'all'`, then narrower levels named for what still works,
 * then `'none'` where a host needs it; the host's level and the view's combine to the narrower.
 */
export interface EditorRestrictions {
  /**
   * A read-only document, as for a viewer or an earlier version, can be looked at, selected in,
   * and copied from, not changed.
   */
  readOnly: boolean
  /** The only tools the host offers, or null to leave the profile's tools as they are. */
  tools: ReadonlySet<Tool> | null
  /** How much of a path vector edit mode may change. */
  pathEdits: PathEdits
  /** Whether layers may change outside vector edit mode. */
  layerEdits: LayerEdits
}

/**
 * The clock preview plays its frames' timelines on, in seconds of `performance.now()`: when they
 * started, and the moment they were paused at, if they are.
 */
export interface PreviewMotion {
  startedAt: number
  pausedAt: number | null
  /** Whether timelines that wait to be started play too, as they do once preview restarts them. */
  started: boolean
}

/** One run of layers as live components: a new revision starts them afresh. */
export interface LiveRun {
  revision: number
  /** The clock the timelines in it play on. */
  motion: PreviewMotion
}

/**
 * What a canvas shows: the design being edited, the design running as a preview whose controls
 * respond to the pointer, or a deck being presented, whose canvas draws what `scene` gives for the
 * moment it draws. Each pane has its own.
 */
export type CanvasView =
  | { id: 'edit' }
  | ({ id: 'play' } & LiveRun)
  | { id: 'present'; scene: () => PlayerScene }

/**
 * How the editor behaves for a canvas, resolved from what the document is for and the view it
 * shows. Front ends read these values
 * rather than asking which view is showing, so a new view is a new profile, not a new branch at
 * every place that behaves differently.
 */
export interface EditorProfile {
  /** What the pointer does on the canvas: every tool, or only panning and zooming. */
  pointer: 'tools' | 'pan'
  /** Which shortcuts run: every one, or only those that switch or leave the view. */
  shortcuts: 'all' | 'view'
  /** Whether the canvas draws what editing needs: selection, hover, pixel grid, and rulers. */
  editChrome: boolean
  /**
   * The run of layers that hold controls as live components, and of animated shaders; a new
   * revision starts them afresh. Its motion is the clock frames' timelines play on. Null while
   * layers draw as designed.
   */
  live: LiveRun | null
  /** Whether the editor's panels stay beside a canvas shown on its own. */
  panels: boolean
  /** The view leaving this one returns to, as Escape does, or null when there is none. */
  leaveTo: CanvasView | null
  /** What a presenting canvas draws in place of the page, at the moment it draws; null otherwise. */
  presentation: (() => PlayerScene) | null
  /**
   * Whether the document can change: actions that edit it, undo, and the canvas's edit handles,
   * text editing, value scrubbing, guide editing, and layer drags.
   */
  edits: boolean
  /** The tools on offer, or null for every tool. */
  tools: ReadonlySet<Tool> | null
  /** How much of a path vector edit mode may change: anything, or only its handles. */
  pathEdits: PathEdits
  /**
   * Whether layers may change: the canvas's edit handles, layer drags, text editing, value
   * scrubbing, and guide editing. None while the document is read-only.
   */
  layerEdits: LayerEdits
  /** Which tool each key picks, by shortcut (`R`, `Shift+S`), as TanStack Hotkeys spells it. */
  toolKeys: Readonly<Partial<Record<string, Tool>>>
  /**
   * The grid moves, resizes, and placements land on while Snap to pixel grid is on, in canvas
   * units: whole pixels in a design, FigJam's 16 on a board.
   */
  snapGrid: number
  /** The grid of dots drawn under the page's layers, in canvas units, as a FigJam board's; null for none. */
  dotGrid: number | null
  /** Whether Figma's pixel grid shows when zoomed in far enough; a FigJam board has none. */
  pixelGrid: boolean
  /**
   * Whether a click looks into a top-level frame by itself, as in Figma Design; on a FigJam
   * board it selects the frame, and double-click or Enter goes inside.
   */
  framesOpen: boolean
  /**
   * What a section's title is coloured from: its fill, as in Figma Design, or its outline, as a
   * FigJam board draws it.
   */
  sectionTitles: 'fill' | 'outline'
  /** Whether design lint checks the document; a FigJam board has none. */
  lint: boolean
  /** Whether the canvas shows rulers, from which guides are dragged; a FigJam board has none. */
  rulers: boolean
  /** Whether the document is a deck, worked on slide by slide from a filmstrip in place of pages. */
  filmstrip: boolean
  /** Whether the canvas offers a minimap of the page; a deck moves slide by slide instead. */
  minimap: boolean
  /**
   * Whether the side panels start open: a design's do, while a board starts on the canvas alone,
   * as FigJam shows it, with the panels a click away.
   */
  panelsOpen: boolean
  /**
   * Whether a selected shape shows the four quick-add handles around it, to add a connected shape
   * on click or drag a connector from that side, as on a FigJam board.
   */
  quickAddHandles: boolean
  /** Whether a selection shows its size below it; a FigJam board shows none. */
  sizeLabels: boolean
  /**
   * Whether a selection has a handle above it that turns it, besides the zones outside its
   * corners; a FigJam board has only those.
   */
  rotationHandle: boolean
}

/** The state a profile resolves from: the document's kind, the pane's view, and the host's limits. */
export type EditorProfileInputs = Pick<
  EditorState,
  'documentKind' | 'canvasView' | 'hostRestrictions'
> &
  Pick<Partial<EditorState>, 'inspecting'>
