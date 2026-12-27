import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { computed, ref } from 'vue'

import { AUTOMATION_HTTP_PORT } from '@open-pencil/core/constants'
import { type MCPToolScope, type ToolDescriptor } from '@open-pencil/mcp/tools'
import { createToolDescriptors } from '@open-pencil/mcp/tools'

const DISABLED_TOOLS_STORAGE_KEY = 'open-pencil:mcp:disabled-tools'
const ROOT_DIRECTORY_STORAGE_KEY = 'open-pencil:mcp:root-directory'
const AUTHENTICATION_ENABLED_STORAGE_KEY = 'open-pencil:mcp:authentication-enabled'
const SELECTION_ONLY_STORAGE_KEY = 'open-pencil:mcp:selection-only'
const PORT_STORAGE_KEY = 'open-pencil:mcp:port'

function configurable(tools: ToolDescriptor[]): ToolDescriptor[] {
  return tools.filter((tool) => tool.availability !== 'eval')
}

const CORE_MCP_TOOLS = configurable(createToolDescriptors(true))

/**
 * The tools the local server offers. Known from Core, so Settings can configure them while no
 * server runs; a running server's own list replaces them.
 */
export const configurableMCPTools = ref<ToolDescriptor[]>(CORE_MCP_TOOLS)

export const disabledMCPTools = useLocalStorage<string[]>(DISABLED_TOOLS_STORAGE_KEY, [])
export const mcpRootDirectory = useLocalStorage(ROOT_DIRECTORY_STORAGE_KEY, '')
const directorySchema = v.object({
  path: v.pipe(v.string(), v.nonEmpty()),
  trusted: v.boolean()
})
export type MCPDirectory = v.InferOutput<typeof directorySchema>
const directoriesSchema = v.pipe(v.string(), v.parseJson(), v.array(directorySchema))
const storedDirectories = useLocalStorage<string | null>('open-pencil:mcp:directories', null, {
  serializer: StorageSerializers.string,
  writeDefaults: false
})

/** Only an unconfigured desktop uses home. An empty or unreadable list never widens access. */
export const mcpDirectories = computed<MCPDirectory[] | null>({
  get() {
    if (storedDirectories.value === null) {
      const path = mcpRootDirectory.value.trim()
      return path ? [{ path, trusted: false }] : null
    }
    const parsed = v.safeParse(directoriesSchema, storedDirectories.value)
    return parsed.success ? parsed.output : []
  },
  set(directories) {
    storedDirectories.value = directories === null ? null : JSON.stringify(directories)
  }
})
export const mcpAuthenticationEnabled = useLocalStorage(AUTHENTICATION_ENABLED_STORAGE_KEY, true)
/** The port the desktop app starts the server on; `OPENPENCIL_MCP_PORT` overrides it. */
export const mcpPort = useLocalStorage(PORT_STORAGE_KEY, AUTOMATION_HTTP_PORT)

/** Unprivileged ports, which any user can open; the desktop app refuses the rest. */
export const MCP_PORT_RANGE = { min: 1024, max: 65535 } as const

export function isMCPPort(value: number): boolean {
  return Number.isInteger(value) && value >= MCP_PORT_RANGE.min && value <= MCP_PORT_RANGE.max
}
/** Whether MCP clients may read only the selected layers; see `MCPToolScope`. */
export const mcpSelectionOnly = useLocalStorage(SELECTION_ONLY_STORAGE_KEY, false)

export function mcpScope(): MCPToolScope {
  return mcpSelectionOnly.value ? 'selection' : 'document'
}

export function setMCPToolDescriptors(tools: ToolDescriptor[]): void {
  // A stopped server, or one that hides its tools behind authentication, reports none.
  configurableMCPTools.value = tools.length > 0 ? configurable(tools) : CORE_MCP_TOOLS
}
