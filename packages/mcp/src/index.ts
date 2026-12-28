#!/usr/bin/env node
import { delimiter } from 'node:path'

import { AUTOMATION_HTTP_PORT } from '@open-pencil/core/constants'
import { MAX_TIMER_MS } from '@open-pencil/std/timing'

import { stdioPathConsent } from '#mcp/consent'
import { readMCPRoots } from '#mcp/root'
import { MCP_VERSION, startServer } from '#mcp/server'
import { readToolPolicyFromEnv } from '#mcp/tool/policy'
import { resolveCORSOrigins } from '#mcp/transport/origins'

if (process.argv.includes('--version')) {
  process.stdout.write(`${MCP_VERSION}\n`)
  process.exit(0)
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stdout.write(
    `openpencil-mcp-http\n\n` +
      `Start the OpenPencil MCP server.\n\n` +
      `On macOS/Linux, the server listens on a Unix domain socket by default\n` +
      `with optional TCP for browser clients. On Windows, only TCP is available.\n\n` +
      `Options:\n` +
      `  --help, -h    Show this help message\n` +
      `  --version     Print the version\n\n` +
      `Environment variables:\n` +
      `  PORT                         TCP port (default: ${AUTOMATION_HTTP_PORT}, set to 0 to disable TCP)\n` +
      `  OPENPENCIL_MCP_SOCKET        Override Unix socket path (recorded in the discovery file)\n` +
      `  OPENPENCIL_MCP_DISCOVERY_PATH Override discovery file (mcp.json) location; defaults to the\n` +
      `                               platform path. Parent dir created 0o700. Mainly for test isolation.\n` +
      `  OPENPENCIL_MCP_TCP           Deprecated — TCP is controlled by PORT (>0 = on, 0 = off)\n` +
      `  OPENPENCIL_MCP_AUTH_TOKEN    Bearer token for MCP and RPC auth\n` +
      `  OPENPENCIL_MCP_ROOT          Allowed directories for file-scoped tools, separated by "${delimiter}" as in PATH\n` +
      `                               (default: home directory on Windows, current working directory elsewhere)\n` +
      `  OPENPENCIL_MCP_EVAL           Set to 1 to enable the eval tool\n` +
      `  OPENPENCIL_MCP_SESSION_IDLE_TIMEOUT_MS\n` +
      `                               Close sessions idle this long, in ms (default: 900000;\n` +
      `                               0 disables). An open GET/SSE stream is not activity.\n` +
      `  OPENPENCIL_MCP_DISABLED_TOOLS Comma-separated tool names to omit\n` +
      `  OPENPENCIL_MCP_SCOPE         "selection" to let clients read only the selected layers\n` +
      `                               (default: "document")\n` +
      `  OPENPENCIL_MCP_CORS_ORIGIN   Allowed CORS origins, comma-separated.\n` +
      `                               Defaults to the desktop app origin, since the app\n` +
      `                               webview is the only view that calls this server.\n` +
      `  OPENPENCIL_MCP_APP_TIMEOUT_MS  If set, close the server and remove its discovery\n` +
      `                               file after no app is attached for this many ms. The\n` +
      `                               grace period starts at startup and after disconnects.\n` +
      `                               Unset/0 disables it (default) — do not set this for\n` +
      `                               manual/CLI use, since nothing may ever register.\n` +
      `  OPENPENCIL_MCP_APP_TOKEN     Token that only registers as the app\n` +
      `  OPENPENCIL_MCP_TOKENLESS_CLIENTS  Set to 1 to let MCP clients connect without a token\n` +
      `  OPENPENCIL_MCP_CONSENT       Set to stdio to ask over stdin/stdout before a tool reads\n` +
      `                               or writes a file it was given\n` +
      `  OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE  Set to 1 to shut down when stdin closes, so a\n` +
      `                               parent that starts the server through a shell wrapper\n` +
      `                               can stop it by closing the pipe. Unset for manual/CLI use.\n`
  )
  process.exit(0)
}

const rawPortText = (process.env.PORT ?? String(AUTOMATION_HTTP_PORT)).trim()
// Reject non-digit strings (including hex like "0x50" and partially-numeric like
// "7600abc") — Number.parseInt would silently parse these, masking misconfig.
if (!/^\d+$/.test(rawPortText)) {
  process.stderr.write(`Error: PORT must be an integer in 0–65535, got "${process.env.PORT}"\n`)
  process.exit(1)
}
const rawPort = Number.parseInt(rawPortText, 10)
// Validate PORT: must be an integer in 0–65535. 0 means "disable TCP".
if (rawPort < 0 || rawPort > 65535) {
  process.stderr.write(`Error: PORT must be an integer in 0–65535, got "${process.env.PORT}"\n`)
  process.exit(1)
}
const port = rawPort
// OPENPENCIL_MCP_TCP is accepted for backward compat but has no effect —
// the PORT value alone determines whether TCP is enabled (PORT=0 is the kill switch).
const withTcp = port > 0

/** Read a millisecond timeout from the environment, exiting on an invalid value. */
function readTimeoutEnv(name: string): number | undefined {
  const text = process.env[name]?.trim()
  if (!text) return undefined
  const timeoutMs = Number(text)
  if (!/^\d+$/.test(text) || timeoutMs > MAX_TIMER_MS) {
    process.stderr.write(`Error: ${name} must be an integer in 0–${MAX_TIMER_MS}, got "${text}"\n`)
    process.exit(1)
  }
  return timeoutMs
}

const appAttachTimeoutMs = readTimeoutEnv('OPENPENCIL_MCP_APP_TIMEOUT_MS')
const sessionIdleTimeoutMs = readTimeoutEnv('OPENPENCIL_MCP_SESSION_IDLE_TIMEOUT_MS')

const toolPolicy = readToolPolicyFromEnv()

const roots = readMCPRoots(process.env)

// A parent that started this server through a shell wrapper cannot always kill it directly
// (on Windows, ending `cmd /c` leaves the process it started running), but its end of the
// stdin pipe closes with it. Watched from before the server starts: path consent already reads
// stdin by then, so a pipe closed during startup would end unnoticed and leave the server
// holding its port.
let parentGone = false
/** Set once the server has started; until then a closed pipe only leaves `parentGone`. */
let requestShutdown: (() => void) | null = null
if (process.env.OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE === '1') {
  const onStdinClosed = () => {
    if (parentGone) return
    parentGone = true
    requestShutdown?.()
  }
  process.stdin.on('end', onStdinClosed)
  process.stdin.on('close', onStdinClosed)
  process.stdin.resume()
}

const handle = await startServer({
  httpPort: withTcp ? port : 0,
  withTcp,
  socketPath: process.env.OPENPENCIL_MCP_SOCKET?.trim() || null,
  enableEval: toolPolicy.allowEval,
  disabledTools: toolPolicy.disabledTools,
  scope: toolPolicy.scope,
  ...(typeof roots === 'string' ? { mcpRoot: roots } : { mcpRoots: roots }),
  // Auth token: undefined → auto-generate, empty string → disable auth,
  // non-empty → use trimmed value. Whitespace-only is rejected to prevent a
  // silent fallback to an auto-generated token when the operator intended to
  // set an explicit one.
  authToken: (() => {
    const raw = process.env.OPENPENCIL_MCP_AUTH_TOKEN
    if (raw === undefined) return undefined
    if (raw === '') return null
    const trimmed = raw.trim()
    if (!trimmed) {
      process.stderr.write(
        'Error: OPENPENCIL_MCP_AUTH_TOKEN is whitespace-only. Set a real token, or use an empty string to disable auth.\n'
      )
      process.exit(1)
    }
    return trimmed
  })(),
  corsOrigin: resolveCORSOrigins(process.env.OPENPENCIL_MCP_CORS_ORIGIN),
  appToken: process.env.OPENPENCIL_MCP_APP_TOKEN?.trim() || null,
  tokenlessClients: process.env.OPENPENCIL_MCP_TOKENLESS_CLIENTS === '1',
  // The desktop app asks the person before a tool reads or writes a file it was given.
  pathConsent:
    process.env.OPENPENCIL_MCP_CONSENT === 'stdio'
      ? stdioPathConsent(process.stdin, process.stdout)
      : undefined,
  appAttachTimeoutMs,
  sessionIdleTimeoutMs
})

const readyMarker = process.env.OPENPENCIL_MCP_READY_MARKER
if (readyMarker && /^open-pencil-ready:[a-f0-9-]{36}$/.test(readyMarker)) {
  process.stderr.write(`${readyMarker}\n`)
}

process.stderr.write(`OpenPencil MCP server\n`)
if (handle.socketPath) process.stderr.write(`  Socket: ${handle.socketPath}\n`)
if (handle.httpPort) process.stderr.write(`  HTTP:   http://127.0.0.1:${handle.httpPort}\n`)

// Graceful shutdown on signals
const shutdown = async () => {
  process.stderr.write('\nShutting down MCP server...\n')
  await handle.close()
  process.exit(0)
}

const stop = () => void shutdown().catch(() => process.exit(1))
requestShutdown = stop

process.on('SIGINT', stop)
process.on('SIGTERM', stop)

if (parentGone) stop()
