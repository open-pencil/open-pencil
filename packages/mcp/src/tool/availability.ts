import type { RegisteredTool } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { DOCUMENT_KINDS, type DocumentKind } from '@open-pencil/scene-graph'

import type { RPCSender } from '#mcp/tool/rpc'

const documentListSchema = v.object({
  documents: v.array(v.looseObject({ kind: v.optional(v.picklist(DOCUMENT_KINDS)) }))
})

const toolAvailabilitySchema = v.object({ unavailable: v.array(v.string()) })

/** The app's answer to a command: its result, unless the app refused or did not answer. */
async function appResult(sendRPC: RPCSender, command: string): Promise<unknown> {
  // Without the app there is nothing to know, and the tools stay as they were.
  const response = await sendRPC({ command, args: {} }).catch(() => null)
  const res = response as { ok?: boolean; result?: unknown } | null
  return res && res.ok !== false ? res.result : undefined
}

/**
 * Which of a session's tools are listed. A tool for some kinds of document only, such as the
 * slide tools for decks, is listed only while a document of its kind is open, so an agent working
 * on a design carries no schemas for decks; the open kinds are read when the session starts and
 * whenever the session lists, opens, or creates documents. A tool the app cannot run now, such as
 * `generate_image` with no image generator set up, is not listed either, so an agent with a tool
 * of its own for the job uses that; the app is asked at the same times. Turning a tool on or off
 * tells the client its list changed.
 */
export function createToolAvailability(sendRPC: RPCSender) {
  const tools: { tool: RegisteredTool; name: string; kinds: readonly DocumentKind[] | null }[] = []
  let open: ReadonlySet<DocumentKind> = new Set()
  let unavailable: ReadonlySet<string> = new Set()

  function apply(): void {
    const opened = open
    for (const { tool, name, kinds } of tools) {
      const wanted =
        (kinds === null || kinds.some((kind) => opened.has(kind))) && !unavailable.has(name)
      if (wanted && !tool.enabled) tool.enable()
      else if (!wanted && tool.enabled) tool.disable()
    }
  }

  /** Follows a `list_documents` result: the kinds of the documents it lists are open. */
  function follow(result: unknown): void {
    const parsed = v.safeParse(documentListSchema, result)
    if (!parsed.success) return
    open = new Set(parsed.output.documents.flatMap((document) => document.kind ?? []))
    apply()
  }

  /** Follows a `tool_availability` result: the tools it names cannot run now. */
  function followAvailability(result: unknown): void {
    const parsed = v.safeParse(toolAvailabilitySchema, result)
    if (!parsed.success) return
    unavailable = new Set(parsed.output.unavailable)
    apply()
  }

  async function refreshAvailability(): Promise<void> {
    const result = await appResult(sendRPC, 'tool_availability')
    if (result !== undefined) followAvailability(result)
  }

  return {
    follow,

    /** Takes a tool, for `kinds` of document only when given, and then off until one is open. */
    add(tool: RegisteredTool, name: string, kinds: readonly DocumentKind[] | null): void {
      if (kinds) tool.disable()
      tools.push({ tool, name, kinds })
    },

    /** Asks the app which tools it cannot run now, apart from a document list it may delay. */
    refreshAvailability,

    /**
     * Asks the app which documents are open and which tools it cannot run now, following each
     * answer as it comes, so a slow one does not hold the other back.
     */
    async refresh(): Promise<void> {
      const documents = async () => {
        const result = await appResult(sendRPC, 'list_documents')
        if (result !== undefined) follow(result)
      }
      await Promise.all([
        tools.some(({ kinds }) => kinds !== null) ? documents() : undefined,
        refreshAvailability()
      ])
    }
  }
}

/** A session's tools, which can ask the app again which of them it can run, as when it returns. */
export type RegisteredTools = Pick<ReturnType<typeof createToolAvailability>, 'refresh'>
