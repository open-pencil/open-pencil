import type { McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { toolAnnotations } from './annotations'
import { GUIDES } from './catalog'
import { jsonResult } from './results'
import { toolInput } from './schema'

/**
 * Registers the guides the local MCP server lists, such as the design JSX reference: fixed text
 * the server answers itself, so an agent with nothing installed reads what `render` accepts.
 */
export function registerGuides(server: McpServer) {
  for (const guide of GUIDES) {
    server.registerTool(
      guide.name,
      {
        description: guide.description,
        inputSchema: toolInput(v.object({})),
        annotations: toolAnnotations(true, false)
      },
      () => jsonResult({ [guide.field]: guide.text })
    )
  }
}
