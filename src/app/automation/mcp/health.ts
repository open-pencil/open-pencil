import { promiseTimeout } from '@vueuse/core'
import { ref } from 'vue'

import { AUTOMATION_HTTP_PORT } from '@open-pencil/core/constants'
import { parseToolDescriptor, type ToolDescriptor } from '@open-pencil/mcp/tools'
import { DEADLINE_MS } from '@open-pencil/std/timing'

import { APP_VERSION } from '@/app/runtime/version'
import { canRunHostProcesses } from '@/app/tauri/capabilities'

import {
  mcpFailure,
  MCP_INSTALL_COMMAND,
  MCP_PACKAGE_NAME,
  MCPStartupError,
  type MCPFailure
} from './failure'
import { mcpPort } from './preferences'

export interface AutomationHealth {
  status: 'ok' | 'no_app'
  version?: string
  authRequired?: boolean
  discoveryPath?: string
  tools?: ToolDescriptor[]
  /** The server tells the app when an agent opens a session, so a chat can wait for its agent. */
  agentSessionEvents?: boolean
  /** The server's `/mcp` takes the client token, which opens nothing else. */
  clientTokens?: boolean
  /** The server reads several folders from `OPENPENCIL_MCP_ROOT`, separated as in PATH. */
  rootList?: boolean
}

/**
 * The port the desktop app started the server on, which `OPENPENCIL_MCP_PORT` may have chosen
 * over Settings; null while it runs none.
 */
export const runningAutomationPort = ref<number | null>(null)

/**
 * The automation server's HTTP origin: the development server's in development, else the port
 * the server runs on or, before it does, the one Settings › MCP names. A package that starts no
 * programs finds a server the person runs on the default port, whose discovery file is the one
 * it may read (`discovery_for_sandbox` in `desktop/src/lib.rs`).
 */
export function automationHTTPURL(): string {
  if (import.meta.env.DEV) return __OPENPENCIL_LOCAL_AUTOMATION_HTTP_URL__
  const configured = canRunHostProcesses() ? mcpPort.value : AUTOMATION_HTTP_PORT
  return `http://127.0.0.1:${runningAutomationPort.value ?? configured}`
}

/** Where the editor registers with the server: the development server's, else the same port. */
export function automationWebSocketURL(): string {
  if (import.meta.env.DEV) return __OPENPENCIL_LOCAL_AUTOMATION_URL__
  return automationHTTPURL().replace(/^http/, 'ws')
}

let healthFailure: MCPFailure | null = null

/** Why the most recent health probe failed. */
export function getAutomationHealthFailure(): MCPFailure | null {
  return healthFailure
}

interface AutomationHealthRecord {
  status?: unknown
  version?: unknown
  installCommand?: unknown
  authRequired?: unknown
  discoveryPath?: unknown
  tools?: unknown
  agentSessionEvents?: unknown
  clientTokens?: unknown
  rootList?: unknown
}

function isAutomationHealthRecord(value: unknown): value is AutomationHealthRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  return typeof value === 'string' ? value : null
}

function optionalBoolean(value: unknown): boolean | null | undefined {
  if (value === undefined) return undefined
  return typeof value === 'boolean' ? value : null
}

function parseToolDescriptors(value: unknown): ToolDescriptor[] | null | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) return null
  const descriptors: ToolDescriptor[] = []
  for (const candidate of value) {
    const descriptor = parseToolDescriptor(candidate)
    if (!descriptor) return null
    descriptors.push(descriptor)
  }
  return descriptors
}

function parseAutomationHealth(value: unknown): AutomationHealth | null {
  if (!isAutomationHealthRecord(value)) return null
  if (value.status !== 'ok' && value.status !== 'no_app') return null
  const version = optionalString(value.version)
  const authRequired = optionalBoolean(value.authRequired)
  const discoveryPath = optionalString(value.discoveryPath)
  const tools = parseToolDescriptors(value.tools)
  const agentSessionEvents = optionalBoolean(value.agentSessionEvents)
  const clientTokens = optionalBoolean(value.clientTokens)
  const rootList = optionalBoolean(value.rootList)
  if (
    version === null ||
    authRequired === null ||
    discoveryPath === null ||
    tools === null ||
    agentSessionEvents === null ||
    clientTokens === null ||
    rootList === null
  ) {
    return null
  }
  const health: AutomationHealth = { status: value.status }
  if (version !== undefined) health.version = version
  if (authRequired !== undefined) health.authRequired = authRequired
  if (discoveryPath !== undefined) health.discoveryPath = discoveryPath
  if (tools !== undefined) health.tools = tools
  if (agentSessionEvents !== undefined) health.agentSessionEvents = agentSessionEvents
  if (clientTokens !== undefined) health.clientTokens = clientTokens
  if (rootList !== undefined) health.rootList = rootList
  return health
}

/**
 * Asks the server at `automationHTTPURL()` for its health with `authToken`, recording why the probe
 * failed for `getAutomationHealthFailure()`.
 */
export async function probeAutomationHealth(
  authToken: string | null
): Promise<AutomationHealth | null> {
  try {
    const headers = authToken ? { Authorization: `Bearer ${authToken}` } : undefined
    const res = await fetch(`${automationHTTPURL()}/health`, {
      headers,
      signal: AbortSignal.timeout(DEADLINE_MS.probe)
    })
    if (!res.ok) {
      // A running server that refuses our token needs a new token; any other
      // status means we are not talking to the server we expect.
      const rejectsCredentials = res.status === 401 || res.status === 403
      healthFailure = rejectsCredentials
        ? mcpFailure('rejected', `HTTP ${res.status}`)
        : mcpFailure('malformed', `HTTP ${res.status}`)
      return null
    }
    const health = parseAutomationHealth(await res.json())
    if (!health) {
      healthFailure = mcpFailure('malformed', `HTTP ${res.status}`)
      return null
    }
    healthFailure = null
    return health
  } catch {
    healthFailure = mcpFailure('unreachable', automationHTTPURL())
    return null
  }
}

/**
 * Returns the major.minor portion of a semver string (e.g. "0.5.1" → "0.5").
 * Returns null if the string is not parseable as semver.
 */
function parseMajorMinor(version: string): string | null {
  const match = version.match(/^(\d+)\.(\d+)/)
  return match ? `${match[1]}.${match[2]}` : null
}

/**
 * Fails unless the server matches this app's major.minor version and takes client tokens, and,
 * when the app gives it several folders, reads them as a list. The error names `installCommand`,
 * which should use the package manager that installed the server.
 */
export function assertCompatibleMCPVersion(
  health: AutomationHealth,
  installCommand: string = MCP_INSTALL_COMMAND,
  folders = 1
): void {
  const runningMajorMinor = health.version ? parseMajorMinor(health.version) : null
  const oursMajorMinor = parseMajorMinor(APP_VERSION)
  if (!oursMajorMinor) return
  if (runningMajorMinor === oursMajorMinor) {
    // The same minor can predate client tokens; its /mcp would refuse the token agents get.
    if (health.clientTokens && (folders <= 1 || health.rootList)) return
    // The same minor can also predate the folder list, which it would read as one folder.
    if (health.clientTokens) {
      throw new MCPStartupError(
        `The running MCP server (v${health.version ?? 'unknown'}) predates the folder list ` +
          `OpenPencil desktop v${APP_VERSION} gives it. ` +
          `Run: ${installCommand}, then restart the MCP server.`,
        mcpFailure('outdated', health.version)
      )
    }
    throw new MCPStartupError(
      `The running MCP server (v${health.version ?? 'unknown'}) predates the client tokens ` +
        `OpenPencil desktop v${APP_VERSION} gives its agents. ` +
        `Run: ${installCommand}, then restart the MCP server.`,
      mcpFailure('outdated', health.version)
    )
  }
  const runningVersion = health.version ? `v${health.version}` : 'an older version'
  // The running server's own install command names its own version, so the fix always
  // comes from this app's version.
  throw new MCPStartupError(
    `OpenPencil desktop v${APP_VERSION} requires ${MCP_PACKAGE_NAME} v${oursMajorMinor}.x ` +
      `(major.minor compatibility), but the running MCP server is ${runningVersion}. ` +
      `Run: ${installCommand}, then restart the MCP server.`,
    mcpFailure('outdated', health.version)
  )
}

/** Probes health `attempts` times, `delayMs` apart, until the server answers. */
export async function pollHealth(
  attempts: number,
  delayMs: number,
  authToken: string | null
): Promise<AutomationHealth | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await promiseTimeout(delayMs)
    const health = await probeAutomationHealth(authToken)
    if (health) return health
  }
  return null
}

/**
 * Polls a server the app just started for as long as it runs, up to a deadline, so a slow start
 * is not mistaken for a failed one. Resolves to null when the deadline passes or the child exits.
 */
export async function waitForHealth(
  deadlineMs: number,
  delayMs: number,
  authToken: string | null,
  childClosed: Promise<unknown>
): Promise<AutomationHealth | null> {
  const exited = childClosed.then(() => 'exited' as const)
  const giveUpAt = Date.now() + deadlineMs
  const deadline = promiseTimeout(deadlineMs).then(() => 'deadline' as const)
  for (;;) {
    const remainingMs = giveUpAt - Date.now()
    if (remainingMs <= 0) return null
    const woke = await Promise.race([
      promiseTimeout(Math.min(delayMs, remainingMs)).then(() => 'waited' as const),
      deadline,
      exited
    ])
    if (woke !== 'waited') return null
    // A probe still running at the deadline does not count.
    const health = await Promise.race([probeAutomationHealth(authToken), deadline, exited])
    // An answer from a server whose process already ended does not count.
    if (health === 'deadline' || health === 'exited') return null
    if (health) return health
  }
}
