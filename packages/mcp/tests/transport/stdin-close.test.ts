import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ENTRY = Bun.resolveSync('#mcp/index', import.meta.dir)
const READY = 'OpenPencil MCP server'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

/** A port nothing listens on, for Windows, which has no Unix socket for the server to use. */
function freePort(): number {
  const probe = Bun.serve({ port: 0, fetch: () => new Response('') })
  const { port } = probe
  void probe.stop(true)
  if (port === undefined) throw new Error('No free port was assigned')
  return port
}

/** Starts the server without waiting for it to be ready. */
function spawnServer(env: Record<string, string>) {
  const directory = mkdtempSync(join(tmpdir(), 'op-mcp-stdin-'))
  const child = Bun.spawn(['bun', ENTRY], {
    stdin: 'pipe',
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      ...process.env,
      // Socket only where there is one: a probed port can be taken by another test before the server
      // binds it, and the server then fails to start.
      PORT: process.platform === 'win32' ? String(freePort()) : '0',
      OPENPENCIL_MCP_SOCKET: join(directory, 'mcp.sock'),
      OPENPENCIL_MCP_AUTH_TOKEN: '',
      ...env
    }
  })
  cleanups.push(() => {
    child.kill()
    rmSync(directory, { recursive: true, force: true })
  })
  return child
}

/** Starts the server and waits until it reports that it is listening. */
async function startServer(env: Record<string, string>) {
  const child = spawnServer(env)
  const reader = child.stderr.getReader()
  const decoder = new TextDecoder()
  let output = ''
  while (!output.includes(READY)) {
    const { done, value } = await reader.read()
    if (done) throw new Error(`The server exited before it was ready: ${output}`)
    output += decoder.decode(value)
  }
  reader.releaseLock()
  return child
}

describe('closing the standard input of the HTTP server', () => {
  test('shuts it down when the parent asked for that', async () => {
    const child = await startServer({ OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE: '1' })
    await child.stdin.end()

    expect(await child.exited).toBe(0)
  })

  test('shuts it down when the parent gave up while it was starting', async () => {
    // Path consent reads the same input, so its end can pass before the server is ready.
    const child = spawnServer({
      OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE: '1',
      OPENPENCIL_MCP_CONSENT: 'stdio'
    })
    await child.stdin.end()

    expect(await child.exited).toBe(0)
  }, 20_000)

  test('leaves a server started by hand running', async () => {
    // Set off explicitly, so a value the test run inherits does not turn it on.
    const child = await startServer({ OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE: '0' })
    await child.stdin.end()
    const outcome = await Promise.race([child.exited, Bun.sleep(500).then(() => 'running')])

    expect(outcome).toBe('running')
  })
})
