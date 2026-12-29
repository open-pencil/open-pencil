import type {
  ColorProfile,
  DocumentKind,
  SceneGraph,
  SceneGraphEvents
} from '@open-pencil/scene-graph'
import type { HistoryChange } from '@open-pencil/scene-graph/undo'
import type { BindingScope } from '@open-pencil/scene-graph/variables'

/** The editor events a room follows to send this peer's edits. */
export interface CollabEditorEvents extends Omit<SceneGraphEvents, 'node:previewUpdated'> {
  'history:changed': (change: HistoryChange) => void
  /** An edit or batch ended without a step, rolled back or changing nothing. */
  'edit:discarded': () => void
  /** An edit ended without a step but kept what it changed, outside the history. */
  'edit:unrecorded': () => void
  'document:libraries-changed': () => void
  'document:color-space-changed': (colorSpace: ColorProfile) => void
  'document:kind-changed': (kind: DocumentKind) => void
  /** A page's layers start loading from the editor's file; `page:loaded` follows when it ends. */
  'page:loading': (pageId: string) => void
  'page:loaded': (pageId: string) => void
}

/**
 * What a room needs of the editor it keeps in step: the graph it edits, the events of local
 * edits, and the refreshes a peer's edit asks for. An editor in the app, or a graph a server builds
 * a revision from, with no events and nothing to redraw.
 */
export interface CollabEditor {
  /** The graph the editor shows now; opening another document replaces it. */
  readonly graph: SceneGraph
  /** Whether this peer only receives the room's changes and sends none of its own. */
  isReadOnly(): boolean
  onEditorEvent<K extends keyof CollabEditorEvents>(
    event: K,
    handler: CollabEditorEvents[K]
  ): () => void
  /** Redraws after a peer's edit changed the graph. */
  requestRender(): void
  /** Lays out again the layers bound to these variables, after a peer changed them. */
  refreshVariables(scope: BindingScope): void
  /** Applies the document settings a peer changed: libraries, color space, kind. */
  refreshDocumentSettings(): void
  /**
   * Whether a page's layers are still in the file the editor opened, to be loaded when the page
   * is first shown. Without it, every page is loaded.
   */
  isPagePending?(pageId: string): boolean
  /**
   * Whether the file the editor opened holds a layer with this ID that is not in the graph yet,
   * which loading its page builds. A room's layer such a load would build waits for the page, so
   * the file's copy is never built beside it; any other joins at once. Without it, every room
   * layer on a pending page waits.
   */
  isLayerPending?(nodeId: string): boolean
  /**
   * The pending page whose load builds a layer of the editor's file, as the file says, or null
   * when no pending page does. The room asks only for a layer a peer moved off that page or
   * deleted before this peer saw it, whose room copy names no page or another one; without it,
   * such a layer waits until something else loads its page.
   */
  pageOfPendingLayer?(nodeId: string): Promise<string | null>
  /**
   * Loads a pending page's layers from the file, with `page:loading` and `page:loaded` around the
   * load. The room asks for a page whose waiting layers a peer changed; without it they wait until
   * something else loads the page.
   */
  loadPage?(pageId: string): Promise<void>
}
