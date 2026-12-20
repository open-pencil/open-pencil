// `mcp__<server>__<tool>`, as coding agents name an MCP server's tools. The server may hold single
// underscores, as Pi writes `open-pencil` as `open_pencil`, so its part ends at the first double one.
const MCP_TOOL_NAME = /^mcp__(.+?)__(.+)$/

/** A tool's own identifier, such as `set_image_fill`, as opposed to a title an agent wrote. */
const TOOL_IDENTIFIER = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/

/** The server and the tool an `mcp__<server>__<tool>` name stands for; null for any other name. */
export function mcpToolNameParts(name: string): { server: string; tool: string } | null {
  const match = MCP_TOOL_NAME.exec(name)
  if (!match) return null
  const [, server = '', tool = ''] = match
  return { server, tool }
}

/** A name without its `mcp__<server>__` prefix. */
export function withoutMCPPrefix(name: string): string {
  return mcpToolNameParts(name)?.tool ?? name
}

/**
 * A tool name as people read it: an identifier as words (`set_image_fill` → Set Image Fill), and
 * anything else, such as the command an agent runs, exactly as it came.
 */
export function toolNameWords(name: string): string {
  if (!TOOL_IDENTIFIER.test(name)) return name
  return name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
