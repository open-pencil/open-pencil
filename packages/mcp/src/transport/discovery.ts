import { access, constants, lstat, readFile, unlink } from 'node:fs/promises'
import { Socket } from 'node:net'

import * as v from 'valibot'

import { writeFileAtomic } from '@open-pencil/core/node/fs'
import { errorMessage } from '@open-pencil/std/errors'
import { DEADLINE_MS, SECOND_MS } from '@open-pencil/std/timing'

import { MCP_TOOL_SCOPES, type MCPToolScope } from '#mcp/tool/scope'
import {
  getDiscoveryPath,
  getSocketPath,
  mcpFilesPort,
  platformHasUnixSockets
} from '#mcp/transport/paths'

/**
 * Metadata written to the discovery file so clients can auto-locate
 * the running MCP server without knowing the socket path or TCP port.
 *
 * WARNING: The discovery file contains a plaintext auth token. Do not sync
 * this file to cloud storage or include it in backups without encryption.
 * Any process running as the same user can read this file.
 */
export interface DiscoveryInfo {
  pid: number
  /** Unix domain socket path, or null on platforms that don't support them (Windows). */
  socketPath: string | null
  httpPort: number
  authRequired: boolean
  authToken: string | null
  /**
   * The token to give an MCP client: it opens `/mcp` and nothing `authToken` opens besides. Null
   * without auth, and absent from a file an older server wrote.
   */
  clientToken?: string | null
  version: string
  startedAt: string
  disabledTools?: string[]
  /** What MCP clients can reach; stdio clients started outside the app follow it. */
  scope?: MCPToolScope
}

const discoveryInfoSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    pid: v.pipe(v.number(), v.integer(), v.minValue(1)),
    version: v.string(),
    httpPort: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65535)),
    authRequired: v.boolean(),
    startedAt: v.string(),
    socketPath: v.nullable(v.pipe(v.string(), v.nonEmpty())),
    authToken: v.nullable(v.string()),
    clientToken: v.optional(v.nullable(v.string())),
    disabledTools: v.optional(v.array(v.string()), () => []),
    scope: v.optional(v.picklist(MCP_TOOL_SCOPES), 'document')
  })
) satisfies v.GenericSchema<string, DiscoveryInfo>

/** Parse discovery file contents, or null when the file is not valid discovery JSON. */
export function parseDiscoveryInfo(raw: string): DiscoveryInfo | null {
  const result = v.safeParse(discoveryInfoSchema, raw)
  return result.success ? result.output : null
}

/**
 * Writes the discovery JSON file at the platform-appropriate location.
 * Overwrites any existing file (from a previous server instance).
 *
 * The file is written all at once with `0o600` permissions, replacing a symlink at the path
 * rather than writing through it, so readers never see half a file and concurrent writers never
 * interleave.
 *
 * WARNING: The auth token is written in plaintext. Do not sync the discovery
 * file to cloud storage or include it in backups without encryption.
 *
 * `port` names the server's files: a server off the default port keeps its own.
 */
export async function writeDiscoveryFile(
  info: DiscoveryInfo,
  port: number = mcpFilesPort()
): Promise<void> {
  const path = await getDiscoveryPath(port)
  const json = JSON.stringify(info, null, 2)
  await writeFileAtomic(path, json, { mode: 0o600 })
}

/**
 * Reads the discovery file. Returns null if:
 * - The file does not exist
 * - The file cannot be parsed
 * - Neither the recorded PID, a connected Unix socket, nor, when the socket refuses access, the
 *   server's TCP port confirms a live server
 *
 * On success, returns the parsed DiscoveryInfo.
 */
export async function readDiscoveryFile(
  port: number = mcpFilesPort()
): Promise<DiscoveryInfo | null> {
  const path = await getDiscoveryPath(port)
  let raw: string
  try {
    raw = await readFile(path, 'utf-8')
  } catch (e) {
    if (!isEnoent(e)) process.stderr.write(`  Discovery: read warning (${errorMessage(e)})\n`)
    return null
  }

  const info = parseDiscoveryInfo(raw)
  if (!info) return null
  // A sandbox may share the server's Unix socket without sharing its PID namespace, or refuse
  // the socket too; a refused socket is not a dead server, so its TCP port then decides.
  if (!isProcessAlive(info.pid)) {
    if (!platformHasUnixSockets() || !info.socketPath) return null
    const socket = await probeSocket(info.socketPath)
    if (socket === 'denied' ? !(await answersOverTcp(info.httpPort)) : socket !== 'connected') {
      return null
    }
  }

  return info
}

/**
 * Removes the discovery file. Does not throw if the file does not exist.
 */
export async function removeDiscoveryFile(port: number = mcpFilesPort()): Promise<void> {
  const path = await getDiscoveryPath(port)
  try {
    await unlink(path)
  } catch (e) {
    if (!isEnoent(e)) throw e
  }
}

// TCP health check is more reliable than Unix socket connections in some
// runtimes (Bun on Linux). We read the discovery file directly instead of
// using readDiscoveryFile() to bypass the isProcessAlive PID check — the
// TCP fetch is a stronger liveness probe than process.kill(pid, 0).
async function isSocketLiveViaTcp(socketPath: string, port: number): Promise<boolean> {
  let discoveryPath: string
  try {
    discoveryPath = await getDiscoveryPath(port)
  } catch {
    return false
  }
  const raw = await readFile(discoveryPath, 'utf-8').catch(() => null)
  if (!raw) return false
  const info = parseDiscoveryInfo(raw)
  if (!info || info.socketPath !== socketPath) return false

  // If TCP is disabled (httpPort <= 0), fall back to PID-based liveness check
  if (info.httpPort <= 0) {
    return isProcessAlive(info.pid)
  }

  return fetch(`http://127.0.0.1:${info.httpPort}/health`, {
    signal: AbortSignal.timeout(DEADLINE_MS.probe)
  })
    .then(() => true)
    .catch((e) => {
      // A timeout means the process is likely alive but slow — don't delete its socket
      if (e instanceof Error && e.name === 'TimeoutError') return true
      return false
    })
}

const healthSchema = v.object({ status: v.picklist(['ok', 'no_app']) })

/**
 * Whether the server answers its health check on `port`, as a live one does at once. Another
 * service on a port the server once had answers with something else, or an error.
 */
async function answersOverTcp(port: number): Promise<boolean> {
  if (port <= 0) return false
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(DEADLINE_MS.probe)
    })
    return response.ok && v.is(healthSchema, await response.json())
  } catch {
    return false
  }
}

/**
 * Direct Unix-socket connection probe. A server binds the socket before
 * writeDiscovery(), so isSocketLiveViaTcp() can return false during that
 * window. This probe connects directly to the socket path — a successful
 * connection or timeout means the socket is live; only ECONNREFUSED means
 * no process is listening.
 */
function probeSocket(socketPath: string): Promise<'connected' | 'refused' | 'denied' | 'unknown'> {
  return new Promise((resolve) => {
    let settled = false
    const socket = new Socket()
    const finish = (result: 'connected' | 'refused' | 'denied' | 'unknown') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      // oxlint-disable-next-line no-multiple-resolved -- settled flag guarantees single resolution
      resolve(result)
    }
    // A socket that neither connects nor refuses in this long has something behind it.
    const timer = setTimeout(() => finish('unknown'), SECOND_MS)
    socket.once('connect', () => finish('connected'))
    socket.once('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ECONNREFUSED') finish('refused')
      // Something is there that this process may not reach, as in a sandbox: never stale.
      else if (code === 'EPERM' || code === 'EACCES') finish('denied')
      else finish('unknown')
    })
    try {
      socket.connect(socketPath)
    } catch {
      finish('unknown')
    }
  })
}

/**
 * Removes a stale Unix domain socket file if it exists and is not live.
 * A socket is considered stale if no process is listening on it.
 */
export async function removeStaleSocket(
  socketPathOverride?: string,
  port: number = mcpFilesPort()
): Promise<void> {
  if (!platformHasUnixSockets()) return

  const socketPath = socketPathOverride ?? (await getSocketPath(port))
  let exists: boolean
  try {
    await access(socketPath, constants.F_OK)
    exists = true
  } catch {
    exists = false
  }

  if (!exists) return

  // Verify the path is actually a socket before unlinking it.
  // A misconfigured OPENPENCIL_MCP_SOCKET could point at a regular file;
  // we must never delete non-socket paths.
  const stat = await lstat(socketPath).catch((e) => {
    if (isEnoent(e)) return null
    throw e
  })
  if (!stat) return
  if (!stat.isSocket()) {
    throw new Error(`Refusing to remove non-socket path: ${socketPath}`)
  }

  if ((await probeSocket(socketPath)) !== 'refused') return
  if (await isSocketLiveViaTcp(socketPath, port)) return

  // No live server claims this socket — remove the stale file.
  try {
    await unlink(socketPath)
  } catch (e) {
    if (e instanceof Error && 'code' in e && (e as NodeJS.ErrnoException).code !== 'ENOENT') {
      process.stderr.write(`Failed to remove stale socket: ${e.message}\n`)
    }
  }
}

/**
 * Checks if a process with the given PID is still running.
 * Uses process.kill(pid, 0) which doesn't send a signal, just checks existence.
 * Works on both Unix and Windows.
 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    if (e instanceof Error && 'code' in e && (e as NodeJS.ErrnoException).code === 'ESRCH') {
      return false
    }
    return true
  }
}

function isEnoent(e: unknown): boolean {
  return e instanceof Error && 'code' in e && (e as NodeJS.ErrnoException).code === 'ENOENT'
}
