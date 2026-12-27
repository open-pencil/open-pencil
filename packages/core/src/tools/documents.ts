import type { DocumentKind } from '@open-pencil/scene-graph'

/** An open document as the app's `list_documents` reports it to MCP and the CLI. */
export type AutomationDocumentSummary = {
  id: string
  name: string
  /** What the document is: a design, a FigJam board, or a slides deck. */
  kind: DocumentKind
  path?: string
  /** Whether it is the tab in front. */
  active: boolean
  /** Whether it is the document of the app chat whose agent asks; absent for other callers. */
  chat?: boolean
  current_page_id: string
  current_page_name: string
  pages: Array<{ id: string; name: string }>
}
