import * as v from 'valibot'

/**
 * The document widget that apps rendering MCP Apps show under a Cloud MCP tool that works on a
 * document, as the server and the widget's page (`src/app/widget/document.ts`) both speak of it.
 * Apps keep a widget by its address, so a changed page takes the next version's.
 */
export const CLOUD_MCP_WIDGET_URI = 'ui://openpencil/document/3'

/** The tool the widget calls for a fresh view ticket; apps keep it from the model. */
export const CLOUD_MCP_VIEW_TOOL = 'view_document'

/** What `view_document` answers: the document's name, its link, and its read-only embed. */
export const cloudDocumentViewSchema = v.object({
  name: v.string(),
  url: v.string(),
  embed_url: v.string()
})
export type CloudDocumentView = v.InferOutput<typeof cloudDocumentViewSchema>

/** What a tool that made a document answers, such as `create_document`, as far as the widget reads it. */
export const cloudCreatedDocumentSchema = v.looseObject({
  document: v.looseObject({ id: v.string() })
})
