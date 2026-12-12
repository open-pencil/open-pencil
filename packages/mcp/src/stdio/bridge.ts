import { request } from 'node:http'
import type { ClientRequest, RequestOptions } from 'node:http'

import type { JSONRPCMessage } from '@modelcontextprotocol/server'

import { isRecord } from '@open-pencil/std/records'

import { createMCPSession } from '#mcp/stdio/session'
import { clientRPCDeadline, serverRPCDeadline } from '#mcp/transport/deadlines'
import { readDiscoveryFile } from '#mcp/transport/discovery'
import { getSocketPath, platformHasUnixSockets } from '#mcp/transport/paths'

type StdioRPCBridgeOptions = {
  /** Override socket path (if known). Auto-discovered if omitted. */
  socketPath?: string | null
  /** Auth token for /rpc Bearer header. */
  authToken?: string | null
  reconnectDelayMs?: number
  onReady?: () => void
  onReconnect?: () => void
  /** Takes what the server sends outside a response, such as a changed tool list. */
  onMessage?: (message: JSONRPCMessage) => void
}

// 35s gives a 5s margin over the worst case (10s app wait + 20s RPC timeout = 30s)
const DISCONNECTED_MESSAGE =
  'OpenPencil app is not connected. ' +
  'STOP and tell the user: "The OpenPencil desktop app is not running or no document is open. ' +
  'Please start the app and open a document, then try again." ' +
  'Do NOT attempt to start the app yourself or retry automatically.'

type TransportMode = 'socket' | 'tcp'

/**
 * What a connection to a socket that is out of reach fails with: a sandbox refusing it (`EPERM`,
 * `EACCES`), or nothing there to answer (`ECONNREFUSED`, `ENOENT`). A path that holds a regular
 * file instead of a socket fails with `ECONNREFUSED` on Linux but `ENOTSOCK` on macOS.
 */
const UNREACHABLE_SOCKET_CODES = new Set(['EPERM', 'EACCES', 'ECONNREFUSED', 'ENOENT', 'ENOTSOCK'])

function isUnreachableSocket(error: unknown): boolean {
  return isRecord(error) && UNREACHABLE_SOCKET_CODES.has(String(error.code))
}

/**
 * Creates an RPC bridge that connects to the MCP server via HTTP
 * over a Unix domain socket.
 *
 * This replaces the previous WebSocket-based bridge with a simpler
 * HTTP approach that natively supports Unix domain sockets.
 */
export function createStdioRPCBridge({
  socketPath: socketPathOverride,
  authToken,
  reconnectDelayMs = 2000,
  onReady,
  onReconnect,
  onMessage
}: StdioRPCBridgeOptions) {
  let resolvedSocketPath: string | null = socketPathOverride ?? null
  let resolvedHttpPort: number | null = null
  let transportMode: TransportMode | null = null
  let ready = false
  let generation = 0
  // A token rotation or transport reset invalidates the server's policy advertisement.
  let policyToken: string | null | undefined
  let wasConnected = false
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let connectPromise: Promise<void> | null = null
  let closed = false
  let authFailure = false
  let socketFailed = false

  // Socket path resolution has two tiers:
  //   Explicit: socketPathOverride parameter — authoritative pin, never
  //             overwritten by discovery during reconnect.
  //   Hint:     OPENPENCIL_MCP_SOCKET env var — resolved through
  //             getSocketPath() and readDiscoveryFile(); NOT treated as
  //             explicit, so the bridge can pick up a changed path from the
  //             discovery file after a server restart.
  const hasExplicitSocketPath = socketPathOverride !== undefined && socketPathOverride !== null
  // Track whether authToken was explicitly provided by the caller.
  // When false, the token is auto-discovered from the discovery file and
  // can be refreshed transparently on 401 without surfacing the error.
  const hasExplicitAuth = authToken !== undefined
  let resolvedAuthToken: string | null = authToken ?? null

  async function resolveAuthToken(): Promise<string | null> {
    if (hasExplicitAuth) return resolvedAuthToken
    if (resolvedAuthToken) return resolvedAuthToken
    const info = await readDiscoveryFile()
    if (info?.authToken) {
      resolvedAuthToken = info.authToken
    }
    return resolvedAuthToken
  }

  async function resolveTransport(): Promise<void> {
    // Already resolved
    if (transportMode) return

    // Try reading the discovery file
    const info = await readDiscoveryFile()

    // When the auth token was not explicitly provided, pick it up from the
    // discovery file whenever we re-read transport info. This ensures the
    // bridge picks up a new server-generated token after a restart without
    // waiting for a 401 response.
    if (!hasExplicitAuth && info?.authToken) {
      resolvedAuthToken = info.authToken
    }

    // When no Unix socket is available, prefer TCP via httpPort
    if (!platformHasUnixSockets()) {
      if (info?.httpPort) {
        resolvedHttpPort = info.httpPort
        transportMode = 'tcp'
        return
      }
      throw new Error('No MCP server discovery info found')
    }

    // Unix: prefer socket path from discovery file, fall back to default.
    // If no socket is available (TCP-only server), use TCP via httpPort.
    // The socketPath option (when provided directly by the caller) takes
    // precedence and is never overwritten by discovery.
    if (hasExplicitSocketPath && resolvedSocketPath) {
      // Caller explicitly provided a socket path — keep it, never overwrite
    } else if (info?.socketPath) {
      resolvedSocketPath = info.socketPath
    } else if (info?.httpPort) {
      // Server is TCP-only (no socket listener) — use TCP
      resolvedHttpPort = info.httpPort
      transportMode = 'tcp'
      return
    } else {
      resolvedSocketPath = await getSocketPath()
    }

    // Also capture httpPort as fallback
    if (info?.httpPort) {
      resolvedHttpPort = info.httpPort
    }

    // If the socket previously failed and TCP is available, use TCP
    // instead of retrying the same stale socket indefinitely.
    if (!hasExplicitSocketPath && socketFailed && resolvedHttpPort) {
      transportMode = 'tcp'
      return
    }

    transportMode = 'socket'
  }

  /** Where a request goes on the transport in use, or null before one is resolved. */
  function requestOptions(
    method: string,
    path: string,
    headers: Record<string, string>
  ): RequestOptions | null {
    if (resolvedAuthToken) headers.Authorization = `Bearer ${resolvedAuthToken}`
    if (transportMode === 'socket' && resolvedSocketPath) {
      return { socketPath: resolvedSocketPath, path, method, headers }
    }
    if (transportMode === 'tcp' && resolvedHttpPort) {
      return { hostname: '127.0.0.1', port: resolvedHttpPort, path, method, headers }
    }
    return null
  }

  /**
   * Makes an HTTP request to the MCP server via socket or TCP.
   */
  function httpRequest(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    headers: Record<string, string> = {}
  ): Promise<{ status: number; data: unknown; req: ClientRequest; sessionId?: string }> {
    return new Promise((resolve, reject) => {
      const bodyJSON = body ? JSON.stringify(body) : undefined
      if (bodyJSON) headers['Content-Type'] = 'application/json'
      const reqOpts = requestOptions(method, path, headers)

      if (!reqOpts) {
        reject(new Error(DISCONNECTED_MESSAGE))
        return
      }

      const req = request(reqOpts, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8')
          let data: unknown
          try {
            data = JSON.parse(raw)
          } catch {
            data = raw
          }
          const sessionId = res.headers['mcp-session-id']
          resolve({
            status: res.statusCode ?? 200,
            data,
            req,
            sessionId: typeof sessionId === 'string' ? sessionId : undefined
          })
        })
        res.on('error', reject)
      })

      req.on('error', reject)
      // Leave the outer client deadline room to report the server's own timeout.
      req.setTimeout(serverRPCDeadline(body ?? {}), () => {
        req.destroy(new Error('Socket timeout'))
      })
      if (bodyJSON) req.write(bodyJSON)
      req.end()
    })
  }

  /**
   * Checks if the server is healthy and the browser is connected.
   */
  async function checkHealth(): Promise<{
    reachable: boolean
    appConnected: boolean
    authFailed: boolean
    /** The socket in use could not be connected to, while TCP may still answer. */
    socketUnreachable?: boolean
  }> {
    try {
      const { status, data } = await httpRequest('GET', '/health')
      if (status === 401) return { reachable: true, appConnected: false, authFailed: true }
      if (status !== 200) return { reachable: false, appConnected: false, authFailed: false }
      const health = data as { status?: string }
      return {
        reachable: health.status === 'ok' || health.status === 'no_app',
        appConnected: health.status === 'ok',
        authFailed: false
      }
    } catch (error) {
      const onSocket = transportMode === 'socket'
      if (!hasExplicitSocketPath && onSocket) socketFailed = true
      return {
        reachable: false,
        appConnected: false,
        authFailed: false,
        socketUnreachable: onSocket && isUnreachableSocket(error)
      }
    }
  }

  /**
   * Attempts to connect to the server. Retries with a fixed delay.
   */
  async function connect(): Promise<void> {
    if (closed) return
    try {
      await resolveTransport()
      if (!resolvedAuthToken) await resolveAuthToken()
    } catch {
      connectPromise = null
      scheduleReconnect()
      return
    }

    // close() may have been called while we were resolving transport.
    // oxlint-disable-next-line no-unnecessary-condition
    if (closed) return

    let health = await checkHealth()
    // oxlint-disable-next-line no-unnecessary-condition
    if (closed) return
    // A sandbox may let the discovery file through but refuse the socket it names. Try TCP in
    // this attempt, so a request waiting for it is answered rather than failed. A socket the
    // caller named stays the only way in.
    if (health.socketUnreachable && !hasExplicitSocketPath && resolvedHttpPort) {
      transportMode = 'tcp'
      health = await checkHealth()
      // oxlint-disable-next-line no-unnecessary-condition
      if (closed) return
    }
    const { reachable, appConnected, authFailed } = health
    if (authFailed) {
      // Auth token is wrong — surface as an auth error rather than a generic
      // disconnect so the caller can prompt for a new token or re-read discovery.
      authFailure = true
      ready = false
      connectPromise = null
      // When using an auto-discovered token, clear it and transportMode so
      // the next reconnect re-reads the discovery file for a fresh token
      // instead of reusing the stale one (which would cause another 401 loop).
      if (!hasExplicitAuth) {
        resolvedAuthToken = null
        transportMode = null
      }
      scheduleReconnect()
      return
    }
    authFailure = false
    if (appConnected) {
      ready = true
      socketFailed = false
      connectPromise = null
      if (wasConnected) {
        onReconnect?.()
      } else {
        wasConnected = true
        onReady?.()
      }
      return
    }

    if (reachable) {
      // Server is up — we can send RPC requests and let the server
      // wait for the desktop app to connect.
      ready = true
      socketFailed = false
      connectPromise = null
      if (!wasConnected) {
        wasConnected = true
        onReady?.()
      }
      return
    }

    transportMode = null
    if (!hasExplicitSocketPath) resolvedSocketPath = null
    resolvedHttpPort = null
    connectPromise = null
    scheduleReconnect()
  }

  function scheduleReconnect() {
    if (closed) return
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
      connectPromise = connect()
    }, reconnectDelayMs)
    reconnectTimer.unref()
  }

  function transportFailed(sent: number) {
    if (sent !== generation || closed) return
    generation++
    if (!hasExplicitSocketPath && transportMode === 'socket') socketFailed = true
    transportMode = null
    if (!hasExplicitSocketPath) resolvedSocketPath = null
    resolvedHttpPort = null
    policyToken = undefined
    ready = false
    scheduleReconnect()
  }

  async function awaitReady(): Promise<void> {
    if (!ready && connectPromise) await connectPromise
    if (authFailure) throw new Error('Unauthorized: check OPENPENCIL_MCP_AUTH_TOKEN')
    if (!ready) throw new Error(DISCONNECTED_MESSAGE)
  }

  async function sessionRequest(...args: Parameters<typeof httpRequest>) {
    const sent = generation
    try {
      return await httpRequest(...args)
    } catch (error) {
      // The server might have executed this request. Rediscover for the next one only.
      transportFailed(sent)
      throw error
    }
  }

  // A stdio client owns one real HTTP MCP session. File handling, the registered tools and
  // consent therefore belong to the same process as for a direct HTTP client.
  const session = createMCPSession({
    async httpRequest(method, path, body, headers) {
      // A replacement may ignore the restriction headers that its predecessor honored.
      for (let attempt = 0; attempt < 2; attempt++) {
        if (
          method !== 'POST' ||
          (body?.method !== 'initialize' && policyToken === resolvedAuthToken)
        )
          break
        const token = resolvedAuthToken
        const sent = generation
        const health = await sessionRequest('GET', '/health')
        if (!ready) throw new Error(DISCONNECTED_MESSAGE)
        if (sent !== generation || token !== resolvedAuthToken) {
          if (attempt === 1) throw new Error('MCP connection changed again during the policy check')
          continue
        }
        if (health.status >= 400) return health
        if (
          health.status !== 200 ||
          !isRecord(health.data) ||
          health.data.stdioSessionPolicy !== true
        ) {
          policyToken = undefined
          throw new Error('Update the OpenPencil MCP HTTP server to use the stdio bridge')
        }
        policyToken = token
        break
      }
      return sessionRequest(method, path, body, headers)
    },
    requestOptions,
    refreshAuth,
    currentToken: () => resolvedAuthToken,
    onMessage,
    reconnectDelayMs
  })

  /**
   * Reads the token again from the discovery file, which a restarted server rewrites. A token
   * the caller set is theirs to correct, so it is never replaced.
   */
  async function refreshAuth(refused: string | null): Promise<boolean> {
    if (hasExplicitAuth) return false
    const token = (await readDiscoveryFile().catch(() => null))?.authToken
    if (resolvedAuthToken !== refused) return resolvedAuthToken !== null
    if (!token || token === refused) return false
    generation++
    resolvedAuthToken = token
    return true
  }

  async function forwardMCP(message: JSONRPCMessage, restrictions: Record<string, string>) {
    await awaitReady()
    return session.forward(message, restrictions)
  }

  async function endMCP(): Promise<void> {
    try {
      await session.end()
    } finally {
      close()
    }
  }

  /**
   * Sends an RPC request to the MCP server.
   *
   * Routes through the /rpc HTTP endpoint, which proxies
   * the call to the connected browser.
   *
   * When using an auto-discovered auth token (hasExplicitAuth === false),
   * a 401 response triggers a transparent retry: the cached token is cleared,
   * the discovery file is re-read for a fresh token, and the request is
   * retried once. Only if the retry also fails is the error surfaced to the
   * caller. This makes server restarts with a new auto-generated token
   * seamless to the AI agent.
   */
  function sendRPC(body: Record<string, unknown>): Promise<unknown> {
    // If not ready, await the in-flight connect() promise first — the
    // bridge may still be resolving transport. Only reject after that
    // completes and we're still not ready.
    return awaitReady().then(
      () =>
        new Promise((resolve, reject) => {
          let settled = false
          const timeout = clientRPCDeadline(body)
          const timer = setTimeout(() => {
            if (settled) return
            settled = true
            reject(new Error(`RPC timeout (${Math.round(timeout / 1000)}s)`))
          }, timeout)

          /**
           * Performs one HTTP request attempt. `allowAuthRetry` controls whether
           * a 401 with an auto-discovered token triggers a re-read and retry.
           * It is set to `false` for the second attempt to prevent infinite loops.
           */
          function attempt(allowAuthRetry: boolean) {
            const sent = generation
            httpRequest('POST', '/rpc', body)
              .then(({ status, data, req }) => {
                // If the overall RPC timeout fired while the request was in-flight,
                // the server may have already executed the tool. Destroying the
                // request only closes the TCP socket — it does not roll back any
                // server-side mutation. Callers must not assume that a timeout
                // means the operation was not executed.
                if (settled) {
                  req.destroy()
                  return undefined
                }

                if (status === 401) {
                  if (allowAuthRetry && !hasExplicitAuth) {
                    // Auto-discovered token may have rotated — re-read the
                    // discovery file for a fresh token and retry transparently.
                    // IMPORTANT: Do NOT clear the timer here — the retry must
                    // still be protected by the overall 35-second timeout.
                    resolvedAuthToken = null
                    void readDiscoveryFile()
                      .then((info) => {
                        if (settled) return undefined
                        if (info?.authToken) {
                          resolvedAuthToken = info.authToken
                          // Keep existing transport mode (socket path / port
                          // doesn't change on server restart — only the token
                          // does). Retry exactly once with the new token.
                          attempt(false)
                          return undefined
                        }
                        clearTimeout(timer)
                        authFailure = true
                        transportMode = null
                        if (!hasExplicitSocketPath) resolvedSocketPath = null
                        resolvedHttpPort = null
                        ready = false
                        settled = true
                        scheduleReconnect()
                        reject(new Error('Unauthorized'))
                        return undefined
                      })
                      .catch(() => {
                        if (settled) return
                        clearTimeout(timer)
                        // Discovery read failed — stale transport state must be
                        // discarded so the bridge re-resolves on reconnect.
                        transportMode = null
                        if (!hasExplicitSocketPath) resolvedSocketPath = null
                        resolvedHttpPort = null
                        ready = false
                        settled = true
                        scheduleReconnect()
                        reject(new Error(DISCONNECTED_MESSAGE))
                      })
                    return undefined
                  }

                  // Explicit token was rejected (config error), or auto-retry
                  // already failed — surface the error immediately.
                  clearTimeout(timer)
                  authFailure = true
                  if (!hasExplicitAuth) {
                    resolvedAuthToken = null
                  }
                  transportMode = null
                  // Clear auto-discovered transport params so resolveTransport()
                  // picks up fresh values from the discovery file on reconnect.
                  if (!hasExplicitSocketPath) resolvedSocketPath = null
                  resolvedHttpPort = null
                  ready = false
                  settled = true
                  scheduleReconnect()
                  reject(new Error('Unauthorized: check OPENPENCIL_MCP_AUTH_TOKEN'))
                  return undefined
                }

                clearTimeout(timer)

                if (status >= 400) {
                  const errData = data as { error?: string }
                  settled = true
                  reject(new Error(errData.error ?? `RPC failed with status ${status}`))
                  return undefined
                }
                settled = true
                resolve(data)
                return undefined
              })
              .catch(() => {
                if (settled) return
                clearTimeout(timer)
                settled = true
                transportFailed(sent)
                reject(new Error(DISCONNECTED_MESSAGE))
              })
          }

          attempt(true)
        })
    )
  }

  /**
   * Stops the reconnect timer and marks the bridge as not ready.
   * Call this to cleanly shut down the bridge and prevent timer leaks.
   */
  function close(): void {
    closed = true
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    session.close()
    ready = false
    connectPromise = null
  }

  // Start connection
  connectPromise = connect()

  return { sendRPC, forwardMCP, endMCP, close }
}
