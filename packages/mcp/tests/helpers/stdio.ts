import { DEADLINE_MS, sleep } from '@open-pencil/std/timing'
import { repoPath } from '@open-pencil/test-support/paths'

/**
 * An MCP client talking to the stdio bridge (`packages/mcp/src/stdio.ts`) in a child process, once
 * the bridge has reached the server. `socketPath` and `authToken` go to it through the
 * environment, and an empty one leaves the bridge to read the discovery file.
 */
export async function createStdioClient(socketPath: string, authToken: string | null) {
  const { Client } = await import('@modelcontextprotocol/client')
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio')
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('OPENPENCIL_MCP_') && value !== undefined) {
      env[key] = value
    }
  }
  if (process.env.OPENPENCIL_MCP_DISCOVERY_PATH) {
    env.OPENPENCIL_MCP_DISCOVERY_PATH = process.env.OPENPENCIL_MCP_DISCOVERY_PATH
  }
  env.PATH = process.env.PATH ?? ''
  // Only set OPENPENCIL_MCP_SOCKET when a socket path exists.
  // An empty string on Windows would break the stdio bridge's transport
  // discovery (it would try to connect to an empty socket path).
  if (socketPath) {
    env.OPENPENCIL_MCP_SOCKET = socketPath
  }
  if (authToken) {
    env.OPENPENCIL_MCP_AUTH_TOKEN = authToken
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [repoPath('packages/mcp/src/stdio.ts')],
    env,
    stderr: 'pipe'
  })

  const client = new Client({ name: 'test-stdio-client', version: '0.0.0' })

  let stderrBuffer = ''

  // The bridge must reach the MCP server before tool calls can be sent.
  // Wait for the stderr readiness marker — this confirms server reachability
  // and ready=true, but document/browser availability is still checked per
  // tool call.
  // Also reject on timeout or stream end so the test fails fast if the
  // bridge never connects.
  const BRIDGE_TIMEOUT = 10_000
  const bridgeConnected = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Bridge did not connect within timeout'))
    }, BRIDGE_TIMEOUT)

    const stderr = transport.stderr
    if (stderr && 'on' in stderr) {
      const stream = stderr as NodeJS.ReadableStream
      stream.on('data', (chunk: Buffer) => {
        // Buffer stderr so the readiness marker is not missed if it
        // straddles a chunk boundary.
        stderrBuffer += chunk.toString()
        if (stderrBuffer.includes('Connected to OpenPencil')) {
          clearTimeout(timer)
          resolve()
        }
      })
      stream.on('end', () => {
        clearTimeout(timer)
        reject(new Error('Bridge stderr stream ended before connection'))
      })
      stream.on('error', (err: Error) => {
        clearTimeout(timer)
        reject(new Error(`Bridge stderr error: ${err.message}`))
      })
    } else {
      clearTimeout(timer)
      reject(new Error('No stderr stream available'))
    }
  })

  // Start the MCP session and wait for the bridge to be ready in parallel.
  // client.connect() handles the JSON-RPC initialize/handshake;
  // bridgeConnected confirms the bridge can actually reach the server.
  try {
    await Promise.all([client.connect(transport), bridgeConnected])
  } catch (err) {
    await client.close().catch(() => undefined)
    await transport.close().catch(() => undefined)
    throw err
  }

  return { client, transport, stderrText: () => stderrBuffer }
}

/** How often `waitUntil` looks again: often enough to add no visible time to a test. */
const POLL_MS = 25

/** Waits for `done` to hold, failing the test with `what` once a slow request would have ended. */
export async function waitUntil(done: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + DEADLINE_MS.request
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await sleep(POLL_MS)
  }
}
