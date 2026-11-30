import type { DocumentKind, SceneGraph } from '@open-pencil/scene-graph'

import { fontStatusCommand, infoCommand } from './document-commands'
import type { RPCCommand } from './types'
import { tokensCommand, variablesCommand } from './variables-command'

export type AutomationDocumentSummary = {
  id: string
  name: string
  /** What the document is: a design, a FigJam board, or a slides deck. */
  kind: DocumentKind
  path?: string
  active: boolean
  current_page_id: string
  current_page_name: string
  pages: Array<{ id: string; name: string }>
}

export type { RPCCommand } from './types'
export * from './document-commands'
export * from './variables-command'

/**
 * Document-wide reads with no Core tool of their own. Everything that works on a page is a tool
 * in `#core/tools`, which the CLI, MCP, and the app's AI run alike.
 */
export const ALL_RPC_COMMANDS = [
  infoCommand,
  fontStatusCommand,
  variablesCommand,
  tokensCommand
] as RPCCommand[]

export function executeRPCCommand(graph: SceneGraph, name: string, args: unknown): unknown {
  const cmd = ALL_RPC_COMMANDS.find((c) => c.name === name)
  if (!cmd) throw new Error(`Unknown command: ${name}`)
  return cmd.execute(graph, args)
}
