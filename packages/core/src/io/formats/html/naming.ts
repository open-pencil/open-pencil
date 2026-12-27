/** The page imported HTML lands on when nothing names it, as the app has always named it. */
export const UNNAMED_HTML_PAGE = 'DOM Import'

/**
 * The page imported HTML lands on: named after its document, a file's name without its extension
 * or a web page's title, else {@link UNNAMED_HTML_PAGE}. The app, `openpencil import`, and the
 * HTML reader the CLI and MCP open files with all name it so.
 */
export function htmlImportPageName(documentName?: string): string {
  return documentName?.trim() || UNNAMED_HTML_PAGE
}
