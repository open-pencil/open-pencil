import type { ToolAnnotations } from '@modelcontextprotocol/server'

/**
 * The hints every Cloud tool gives, each set, as ChatGPT's review asks: no tool reaches past the
 * caller's documents, and only ones that delete or overwrite are destructive.
 */
export function toolAnnotations(readOnly: boolean, destructive: boolean): ToolAnnotations {
  return { readOnlyHint: readOnly, destructiveHint: destructive, openWorldHint: false }
}
