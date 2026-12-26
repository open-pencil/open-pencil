#!/usr/bin/env node
import { resolve } from 'node:path'

import { isJSONRPCRequest, type JSONRPCMessage } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

import { errorMessage } from '@open-pencil/std/errors'

import { createStdioRPCBridge } from '#mcp/stdio/bridge'
import { parseToolScope } from '#mcp/tool/scope'
import { MCP_VERSION } from '#mcp/version'

if (process.argv.includes('--version')) {
  process.stdout.write(`${MCP_VERSION}\n`)
  process.exit(0)
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stdout.write(
    `openpencil-mcp\n\n` +
      `Start the OpenPencil MCP stdio bridge.\n\n` +
      `Connects to the MCP server via Unix domain socket on macOS/Linux ` +
      `(with TCP fallback) or via TCP on Windows.\n` +
      `The MCP server is started by the OpenPencil\n` +
      `desktop app; this bridge only forwards stdio JSON-RPC to it.\n\n` +
      `Options:\n` +
      `  --help, -h    Show this help message\n` +
      `  --version     Print the version\n\n` +
      `Environment variables:\n` +
      `  OPENPENCIL_MCP_SOCKET        Override socket path (auto-discovered from discovery file when unset)\n` +
      `  OPENPENCIL_MCP_AUTH_TOKEN    Bearer token for RPC auth\n` +
      `  OPENPENCIL_MCP_ROOT          Optional further restriction on the server's file directories\n` +
      `                               (default: use the server configuration)\n` +
      `  OPENPENCIL_MCP_EVAL          Set to 1 to enable the eval tool\n` +
      `  OPENPENCIL_MCP_DISABLED_TOOLS Comma-separated tool names to omit; defaults to the app setting\n` +
      `  OPENPENCIL_MCP_SCOPE         "selection" to read only the selected layers; defaults to the app setting\n`
  )
  process.exit(0)
}

// These headers can only narrow what the server already allows.
const restrictions: Record<string, string> = {
  'x-openpencil-stdio': '1',
  'x-openpencil-scope': parseToolScope(process.env.OPENPENCIL_MCP_SCOPE),
  'x-openpencil-disabled-tools': process.env.OPENPENCIL_MCP_DISABLED_TOOLS ?? '',
  'x-openpencil-disable-eval': process.env.OPENPENCIL_MCP_EVAL === '1' ? '0' : '1'
}
const root = process.env.OPENPENCIL_MCP_ROOT?.trim()
if (root) restrictions['x-openpencil-root'] = encodeURIComponent(resolve(root))
// Auth token: undefined → auto-discover from discovery file, empty string →
// disable auth, whitespace-only → reject (same fail-fast as index.ts to catch
// misconfiguration), otherwise → use the trimmed value.
const rawAuthToken = process.env.OPENPENCIL_MCP_AUTH_TOKEN
if (rawAuthToken !== undefined && rawAuthToken !== '' && rawAuthToken.trim() === '') {
  process.stderr.write(
    'Error: OPENPENCIL_MCP_AUTH_TOKEN is whitespace-only. Set a real token, or use an empty string to disable auth.\n'
  )
  process.exit(1)
}
function resolveAuthToken(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return undefined
  if (raw === '') return null
  return raw.trim()
}
const authToken = resolveAuthToken(rawAuthToken)

// OPENPENCIL_MCP_SOCKET is intentionally NOT forwarded as an explicit socketPath.
// The bridge reads the socket path from the discovery file (whose `socketPath`
// field records the override) via auto-discovery. Treating the env var as an
// explicit pin would prevent the bridge from following discovery updates after
// a server restart.
const transport = new StdioServerTransport()
const bridge = createStdioRPCBridge({
  authToken,
  onMessage: (message) => {
    void transport.send(message).catch(() => undefined)
  },
  onReady: () => {
    process.stderr.write(
      'Connected to OpenPencil MCP server; document availability is checked per tool call\n'
    )
  },
  onReconnect: () => {
    process.stderr.write(
      'Reconnected to OpenPencil MCP server; document availability is checked per tool call\n'
    )
  }
})

async function forward(message: JSONRPCMessage): Promise<void> {
  try {
    const response = await bridge.forwardMCP(message, restrictions)
    if (response) await transport.send(response)
  } catch (error) {
    if (isJSONRPCRequest(message))
      await transport.send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32603, message: errorMessage(error) }
      })
  }
}
transport.onmessage = (message) => {
  void forward(message)
}

// The SDK's transport does not report its client leaving, so the session is given back here:
// when the input ends, or when the client stops this process. The session ends once; a signal
// still exits after it, even when the input ended first.
let ended: Promise<unknown> | undefined
function end(exit: boolean) {
  ended ??= bridge.endMCP().catch(() => undefined)
  if (exit) void ended.finally(() => process.exit(0))
}
process.stdin.once('end', () => end(false))
process.stdin.once('close', () => end(false))
process.once('SIGTERM', () => end(true))
process.once('SIGINT', () => end(true))
await transport.start()

process.on('uncaughtException', (err) => {
  process.stderr.write(`Fatal: ${err instanceof Error ? err.message : err}\n`)
  process.exit(1)
})

process.on('unhandledRejection', (reason: unknown) => {
  const message = errorMessage(reason)
  process.stderr.write(`Fatal: unhandled rejection — ${message}\n`)
  process.exit(1)
})
