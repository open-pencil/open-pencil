import { filename } from 'pathe/utils'

import type { IOFormatAdapter } from '#core/io/types'

/**
 * Reads HTML files where the HTML engine can load, as in the CLI and the MCP server. It does not
 * match inline SVG to icons by how it draws, so opening a page asks no icon service; SVG the page
 * names with `data-icon` is still that icon. `readHTMLDocument` with a matcher matches, as
 * `openpencil import` passes one. The engine loads with the first page read, so registering the
 * reader costs a CLI that opens another format nothing.
 */
export const headlessHTMLReader: IOFormatAdapter<'html'> = {
  id: 'html',
  label: 'HTML',
  role: 'interchange-document',
  category: 'document',
  extensions: ['html', 'htm'],
  mimeTypes: ['text/html'],
  support: { readDocument: true },
  async readDocument(input) {
    const { readHTMLDocument } = await import('./import')
    const { graph } = await readHTMLDocument(new TextDecoder().decode(input.data), {
      pageName: input.name ? filename(input.name) : undefined,
      readAsset: input.readAsset
        ? async (path) => (await input.readAsset?.(path)) ?? null
        : undefined
    })
    return { graph, sourceFormat: 'html' }
  }
}
