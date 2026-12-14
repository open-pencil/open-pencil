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
   * Loads a pending page's layers from the file, with `page:loading` and `page:loaded` around the
   * load. The room asks for a page it brings layers for, which wait until the page loads; without
   * it they wait until something else loads the page.
   */
  loadPage?(pageId: string): Promise<void>
}
