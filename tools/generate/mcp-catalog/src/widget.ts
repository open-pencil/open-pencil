import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { buildDocumentWidget } from '@open-pencil/vite-config/widget'

/**
 * The document widget as a Cloud server serves it to MCP clients: its page (`pages/widget.html`)
 * built into one HTML document.
 */
export const CLOUD_MCP_WIDGET_PATH = 'packages/cloud/src/server/mcp/document-widget.json'

export async function writeCloudMCPWidget(root: string): Promise<void> {
  const target = join(root, CLOUD_MCP_WIDGET_PATH)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, `${JSON.stringify({ html: await buildDocumentWidget(root) }, null, 2)}\n`)
}
