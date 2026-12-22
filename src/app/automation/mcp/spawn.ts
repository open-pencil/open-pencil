import { invoke } from '@tauri-apps/api/core'
import { homeDir } from '@tauri-apps/api/path'
import { promiseTimeout } from '@vueuse/core'
import { compact } from 'es-toolkit/array'
import { noop } from 'es-toolkit/function'
import * as v from 'valibot'

import { createDeferred } from '@open-pencil/std/async'
import { errorMessage, toError } from '@open-pencil/std/errors'
import { SECOND_MS } from '@open-pencil/std/timing'

import { companionPackageManager, globalInstallCommand } from '@/app/ai/agents/setup/companions'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import { isTauri } from '@/app/tauri/env'
import { startHostProgram, type HostChild, type HostClose } from '@/app/tauri/host'

import { DEV_MCP_RESTART_PATH, type DevMCPConfiguration } from './dev-control'
import {
  computeExpectedDiscoveryPath,
  discoveryFileExists,
  readDiscoveryToken,
  resolveDiscoveryPath
} from './discovery'
import {
  classifySpawnFailure,
  failureFromError,
  mcpFailure,
  MCP_INSTALL_TARGET,
  MCPStartupError,
  type MCPFailure
} from './failure'
import {
  assertCompatibleMCPVersion,
  automationHTTPURL,
  pollHealth,
  probeAutomationHealth,
  runningAutomationPort,
  waitForHealth,
  type AutomationHealth
} from './health'
import {
  disabledMCPTools,
  mcpAuthenticationEnabled,
  mcpDirectories,
  mcpPort,
  mcpRootDirectory,
  mcpScope,
  type MCPDirectory
} from './preferences'

export interface AutomationServerHandle {
  disconnect: () => void | Promise<void>
  authToken: string | null
  managed: boolean
}

export function getMCPServerURL(): string {
  return `${automationHTTPURL()}/mcp`
}

const DEV_AUTOMATION_AUTH_TOKEN =
  import.meta.env.DEV && typeof __OPENPENCIL_LOCAL_AUTOMATION_TOKEN__ === 'string'
    ? __OPENPENCIL_LOCAL_AUTOMATION_TOKEN__
    : null
const MAX_STARTUP_STDERR_LENGTH = 8_192

interface MCPLookup {
  available: boolean
  path: string | null
  searched: string[]
}
// While no app is attached, the spawned server waits this long for a register
// or reconnect before closing itself and removing its discovery file. This
// prevents a server that outlives a crashed/reloaded app from squatting the
// port forever while still allowing brief renderer reloads (issue #488). The
// desktop app passes it as `OPENPENCIL_MCP_APP_TIMEOUT_MS` (`desktop/src/host/program.rs`).
const MCP_APP_ATTACH_TIMEOUT_MS = 30_000
// A server started from a cold npm shim can take longer than a few seconds to answer (14.8 s on
// a Windows VM, issue #1167). The app waits this long for it, leaving the rest of the attach
// grace above for the app to connect once it does.
const MCP_STARTUP_HEALTH_DEADLINE_MS = MCP_APP_ATTACH_TIMEOUT_MS - 10_000
// A server killed for failing the version check exits at once; this bounds the wait for it.
const MCP_EXIT_AFTER_KILL_MS = 2 * SECOND_MS

/** Delays used while a spawned server comes up; tests shorten them. */
export interface MCPStartupTiming {
  /** How long to watch for the child exiting before polling its health. */
  earlyExitMs: number
  /** Delay before each of the health polls after spawning. */
  healthPollMs: number
  /** How long to keep polling while the child runs before giving up on it. */
  healthDeadlineMs?: number
}
const DEFAULT_STARTUP_TIMING: MCPStartupTiming = { earlyExitMs: 250, healthPollMs: 1000 }

let runtimeAutomationAuthToken: string | null = DEV_AUTOMATION_AUTH_TOKEN
/**
 * The token agents connect with, when the desktop app runs the server and holds its own token:
 * the editor gets this one and an app token, never the server's (`desktop/src/host/mcp.rs`).
 */
let runtimeClientToken: string | null = null
let runtimeAutomationStartupError: Error | null = null
let runtimeAutomationStartupFailure: MCPFailure | null = null
// How many folders the last launch gave its server, which a server must be able to read as a list.
let launchedFolderCount = 1

/**
 * The startup failure recorded by the most recent spawn attempt. Settings uses
 * this so a missing install, a rejected shell command, or a server that exited
 * is reported instead of a single generic health message.
 */
/** The token agents connect with, when the desktop app runs the server; see `runtimeClientToken`. */
export function desktopMCPClientToken(): string | null {
  return runtimeClientToken
}

const editorTokensSchema = v.nullable(
  v.object({
    appToken: v.string(),
    clientToken: v.string(),
    port: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))
  })
)

/** The tokens the desktop app made for the server it runs, and its port; null while it runs none. */
async function readMCPTokens(): Promise<v.InferOutput<typeof editorTokensSchema>> {
  return v.parse(editorTokensSchema, await invoke<unknown>('mcp_tokens'))
}

export function getAutomationStartupError(): Error | null {
  return runtimeAutomationStartupError
}

export function getAutomationStartupFailure(): MCPFailure | null {
  return runtimeAutomationStartupFailure
}

/** Why this app cannot use the server that answered health, judged as its launch would judge it. */
export function automationCompatibilityFailure(health: AutomationHealth): MCPFailure | null {
  try {
    assertCompatibleMCPVersion(health, undefined, launchedFolderCount)
    return null
  } catch (error) {
    return failureFromError(error)
  }
}

function missingMCPError(searched: string[] = []): Error {
  return new MCPStartupError(
    `MCP automation is not installed. Install ${MCP_INSTALL_TARGET} globally with your package manager, then restart OpenPencil.`,
    searched.length > 0
      ? mcpFailure('not-installed', searched.join(', '))
      : mcpFailure('not-installed')
  )
}

function rememberStartupError(error: unknown): null {
  runtimeAutomationStartupError = toError(error)
  runtimeAutomationStartupFailure = classifySpawnFailure(error)
  return null
}

/**
 * The server's health. When the desktop app runs the server, the editor reads it with the client
 * token, which sees the tools, as its own app token only registers it.
 */
export async function readAutomationHealth(
  authToken: string | null = runtimeAutomationAuthToken
): Promise<AutomationHealth | null> {
  return probeAutomationHealth(runtimeClientToken ?? authToken)
}

/**
 * Checks that a running server is one this app can use and reads its auth token from the
 * discovery file, failing when the server requires a token the file does not hold.
 */
async function readRunningServerToken(
  health: AutomationHealth
): Promise<{ discoveryPath: string; token: string | null }> {
  assertCompatibleMCPVersion(health)
  const discoveryPath = await resolveDiscoveryPath(health.discoveryPath)
  const token = await readDiscoveryToken(discoveryPath)
  if (health.authRequired && !token) {
    throw new Error(
      'MCP server requires authentication but the discovery token could not be read. ' +
        'Ensure the discovery file is accessible and contains an auth token.'
    )
  }
  return { discoveryPath, token }
}

export async function getAutomationAuthToken(): Promise<string | null> {
  if (runtimeAutomationAuthToken) return runtimeAutomationAuthToken
  const health = await readAutomationHealth()
  if (!health) {
    if (runtimeAutomationStartupError) throw runtimeAutomationStartupError
    throw new Error(
      'MCP server is not reachable. Ensure the desktop app is running and the MCP server has started.'
    )
  }
  const { discoveryPath, token } = await readRunningServerToken(health)
  // When token is null and auth is not required, verify the discovery file
  // actually exists. A missing file means the server hasn't finished starting
  // (discovery file is written after listeners are up). Without this check,
  // we'd return null (meaning "auth disabled") when the server isn't ready
  // yet, causing ACP sessions to proceed without auth.
  if (!token && !health.authRequired) {
    const fileExists = await discoveryFileExists(discoveryPath)
    if (!fileExists) {
      throw new Error(
        `MCP server not yet ready — discovery file not found at ${discoveryPath}. ` +
          'Wait for the server to finish starting and try again.'
      )
    }
  }
  runtimeAutomationAuthToken = token
  return runtimeAutomationAuthToken
}

async function readExistingServerHandle(): Promise<AutomationServerHandle | null> {
  const expectedDiscoveryPath = await computeExpectedDiscoveryPath()
  if (!(await discoveryFileExists(expectedDiscoveryPath))) return null

  const health = await readAutomationHealth()
  if (!health) return null
  const { token } = await readRunningServerToken(health)
  runtimeAutomationAuthToken = token
  return { disconnect: noop, authToken: token, managed: false }
}

async function configureDevMCP(): Promise<AutomationServerHandle> {
  if (!DEV_AUTOMATION_AUTH_TOKEN) throw new Error('MCP development control token is unavailable')
  const configuration: DevMCPConfiguration = {
    authenticationEnabled: mcpAuthenticationEnabled.value,
    rootDirectory: mcpRootDirectory.value,
    disabledTools: [...disabledMCPTools.value],
    scope: mcpScope()
  }
  const response = await fetch(DEV_MCP_RESTART_PATH, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${DEV_AUTOMATION_AUTH_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(configuration)
  })
  if (!response.ok) {
    throw new MCPStartupError(
      `Failed to configure development MCP server (${response.status})`,
      mcpFailure('unknown', `HTTP ${response.status}`)
    )
  }
  const authToken = configuration.authenticationEnabled ? DEV_AUTOMATION_AUTH_TOKEN : null
  const health = await pollHealth(10, 250, authToken)
  if (!health)
    throw new MCPStartupError(
      'Development MCP server did not become healthy',
      mcpFailure('timeout', `${automationHTTPURL()}/health`)
    )
  runtimeAutomationAuthToken = authToken
  return { disconnect: noop, authToken, managed: true }
}

/** Whether a server's error says another program listens on its TCP `port`. */
function takesPort(stderr: string, port: number): boolean {
  return stderr
    .split('\n')
    .some((line) => line.includes('EADDRINUSE') && line.trimEnd().endsWith(`:${port}`))
}

function exitedStartupError(
  message: string,
  event: { code: number | null; signal: number | null },
  stderr: string,
  port: number
): MCPStartupError {
  const details = stderr.trim()
  return new MCPStartupError(
    `${message} (code ${event.code ?? 'null'}, signal ${event.signal ?? 'null'})${details ? `: ${details}` : '.'}`,
    // Node names a taken address with its error code; only the TCP port is the one Settings sets.
    takesPort(details, port)
      ? mcpFailure('port-in-use', String(port))
      : mcpFailure(
          'exited',
          compact([
            `code=${event.code ?? 'null'}`,
            `signal=${event.signal ?? 'null'}`,
            details
          ]).join(' ')
        )
  )
}

async function startMCPIfNeeded(timing: MCPStartupTiming): Promise<AutomationServerHandle | null> {
  runtimeAutomationStartupError = null
  runtimeAutomationStartupFailure = null
  if (import.meta.env.DEV) return configureDevMCP()
  if (!isTauri()) return null
  // A sandboxed package cannot start the server; one the user runs is still found through its
  // discovery file, which the desktop app lets such a package read.
  if (!canRunHostProcesses()) return readExistingServerHandle()
  return launchMCPServer(timing)
}

type EditorTokens = NonNullable<v.InferOutput<typeof editorTokensSchema>>

/** Forgets the tokens of a server that ended, unless a later server's replaced them already. */
function forgetDesktopTokens(tokens: EditorTokens | null) {
  if (!tokens) return
  if (runtimeAutomationAuthToken === tokens.appToken) runtimeAutomationAuthToken = null
  if (runtimeClientToken === tokens.clientToken) runtimeClientToken = null
  if (runningAutomationPort.value === tokens.port) runningAutomationPort.value = null
}

/**
 * Has the app confirm the folders trusted in Settings, in a system dialog the editor cannot
 * answer. A folder the person refuses has its trust turned off, so the server starts with it
 * untrusted and the next start does not ask again.
 */
async function confirmTrust(directories: MCPDirectory[]): Promise<MCPDirectory[]> {
  if (!directories.some((directory) => directory.trusted)) return directories
  const answer = await invoke<unknown>('mcp_trust_directories', { directories })
  const refused = new Set(v.parse(v.array(v.string()), answer))
  if (refused.size === 0) return directories
  const untrust = (list: MCPDirectory[]) =>
    list.map((directory) =>
      refused.has(directory.path) ? { ...directory, trusted: false } : directory
    )
  // Settings changed while the person answered keep the change, so a folder turned off meanwhile
  // stays off; only the refused folders change. This start uses the folders that were asked
  // about, and later changes apply from the next one, as any change in Settings does.
  if (mcpDirectories.value) mcpDirectories.value = untrust(mcpDirectories.value)
  return untrust(directories)
}

async function launchMCPServer(timing: MCPStartupTiming): Promise<AutomationServerHandle | null> {
  const lookup = await invoke<MCPLookup>('mcp_lookup')
  if (!lookup.available) return rememberStartupError(missingMCPError(lookup.searched))

  const directories = mcpDirectories.value ?? [
    { path: await resolveTauriHomeDir(), trusted: false }
  ]
  if (directories.length === 0) {
    return rememberStartupError(
      new Error('Add a folder in MCP settings before starting the server.')
    )
  }
  const [first] = directories
  const confirmed = await confirmTrust(directories)
  launchedFolderCount = confirmed.length
  let startupStderr = ''
  // The tokens this launch stored, which its server's end forgets.
  let owned: EditorTokens | null = null
  // The port this launch's server took, which its end gives back to Settings.
  let launchedPort: number | null = null
  // Set by the close handler; read through a function, since it changes between awaits.
  const end = { seen: false }
  const hasEnded = () => end.seen
  const closed = createDeferred<HostClose>()
  const childClosed = closed.promise.then(({ code, signal }) => {
    end.seen = true
    forgetDesktopTokens(owned)
    if (launchedPort !== null && runningAutomationPort.value === launchedPort) {
      runningAutomationPort.value = null
    }
    return { code, signal }
  })
  let child: HostChild
  try {
    // The desktop app starts the server on its port, with the editor's origin allowed to call it.
    child = await startHostProgram(
      {
        kind: 'mcpServer',
        port: mcpPort.value,
        tokenlessClients: !mcpAuthenticationEnabled.value,
        root: first.path,
        directories: confirmed,
        disabledTools: [...disabledMCPTools.value],
        scope: mcpScope()
      },
      {
        onStderr: (text) => {
          if (startupStderr.length >= MAX_STARTUP_STDERR_LENGTH) return
          startupStderr += text.slice(0, MAX_STARTUP_STDERR_LENGTH - startupStderr.length)
        },
        onClose: (event) => closed.resolve(event)
      }
    )
  } catch (error) {
    return rememberStartupError(error)
  }
  // The desktop app made the tokens: the app's registers this editor, and the client's reads the
  // tools and connects agents.
  const tokens = await readMCPTokens().catch(() => null)
  if (!tokens) {
    await child.kill().catch(() => undefined)
    return rememberStartupError(
      new MCPStartupError(
        'The desktop app did not hand over the MCP server’s tokens.',
        mcpFailure('unknown')
      )
    )
  }
  // The port the app started it on, which `OPENPENCIL_MCP_PORT` may have chosen over Settings.
  // A server that ended already, even before its port arrived, leaves the Settings port.
  launchedPort = tokens.port
  if (!hasEnded()) runningAutomationPort.value = tokens.port
  const earlyExit = await Promise.race([
    childClosed,
    promiseTimeout(timing.earlyExitMs).then(() => null)
  ])
  if (earlyExit) {
    return rememberStartupError(
      exitedStartupError(
        'MCP server exited before startup completed',
        earlyExit,
        startupStderr,
        tokens.port
      )
    )
  }
  const health = await waitForHealth(
    timing.healthDeadlineMs ?? MCP_STARTUP_HEALTH_DEADLINE_MS,
    timing.healthPollMs,
    tokens.clientToken,
    childClosed
  )

  if (health) {
    try {
      // The manager that installed this copy updates it; another would install a second copy.
      assertCompatibleMCPVersion(
        health,
        globalInstallCommand(MCP_INSTALL_TARGET, companionPackageManager(lookup.path)),
        confirmed.length
      )
      runtimeAutomationAuthToken = tokens.appToken
      runtimeClientToken = tokens.clientToken
      owned = tokens
      runtimeAutomationStartupError = null
      runtimeAutomationStartupFailure = null
      return {
        disconnect: async () => {
          await child.kill().catch((e) => {
            console.error('[MCP] Failed to kill server:', e)
          })
          forgetDesktopTokens(tokens)
        },
        authToken: tokens.appToken,
        managed: true
      }
    } catch (err) {
      // Killing only signals the child; wait for it to exit so its port is free for the next start.
      await child.kill().catch(() => undefined)
      await Promise.race([childClosed, promiseTimeout(MCP_EXIT_AFTER_KILL_MS)])
      forgetDesktopTokens(tokens)
      throw err
    }
  }

  // A child that exited while the app waited for it is a crash, not a slow start.
  const exitedWhileWaiting = await Promise.race([childClosed, Promise.resolve(null)])
  try {
    await child.kill().catch(() => undefined)
  } finally {
    runtimeAutomationAuthToken = null
  }
  if (exitedWhileWaiting) {
    return rememberStartupError(
      exitedStartupError(
        'MCP server exited before it answered',
        exitedWhileWaiting,
        startupStderr,
        tokens.port
      )
    )
  }
  return rememberStartupError(
    new MCPStartupError(
      `MCP server did not become healthy within the startup timeout${startupStderr.trim() ? `: ${startupStderr.trim()}` : '.'}`,
      mcpFailure('timeout', startupStderr)
    )
  )
}

export async function spawnMCPIfNeeded(
  timing: MCPStartupTiming = DEFAULT_STARTUP_TIMING
): Promise<AutomationServerHandle | null> {
  try {
    return await startMCPIfNeeded(timing)
  } catch (error) {
    return rememberStartupError(error)
  }
}

/**
 * Returns the user's home directory. Used as the default OPENPENCIL_MCP_ROOT
 * so file-scoped tools operate on paths inside ~, which is writable and
 * matches user expectations. Throws if the Tauri path plugin is unavailable
 * — this function is only invoked under !import.meta.env.DEV && isTauri(),
 * so the Tauri path plugin should always succeed. A silent fallback to '/'
 * would defeat path scoping in resolveSafePath, and process.cwd() is
 * unpredictable and may also be too broad.
 */
async function resolveTauriHomeDir(): Promise<string> {
  try {
    const dir = await homeDir()
    if (!dir) {
      throw new Error('homeDir() returned an empty string')
    }
    return dir
  } catch (e) {
    throw new Error(
      'Failed to resolve home directory for MCP root. ' +
        'The MCP server requires a home directory to scope file operations. ' +
        errorMessage(e)
    )
  }
}
