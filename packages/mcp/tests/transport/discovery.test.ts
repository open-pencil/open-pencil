import { describe, expect, test } from 'bun:test'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer, type ServerResponse } from 'node:http'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseDiscoveryInfo } from '@open-pencil/mcp/discovery'

import { readDiscoveryFile } from '#mcp/transport/discovery'

const VALID = {
  pid: 4242,
  socketPath: '/tmp/open-pencil.sock',
  httpPort: 7600,
  authRequired: true,
  authToken: 'token',
  version: '1.0.0',
  startedAt: '2026-01-01T00:00:00.000Z'
}

test.skipIf(process.platform === 'win32')(
  'discovers a live socket outside the client PID namespace',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'op-mcp-'))
    const socketPath = join(dir, 'mcp.sock')
    const path = join(dir, 'discovery.json')
    const previous = process.env.OPENPENCIL_MCP_DISCOVERY_PATH
    const server = createServer((socket) => socket.end())
    try {
      process.env.OPENPENCIL_MCP_DISCOVERY_PATH = path
      await writeFile(
        path,
        JSON.stringify({ ...VALID, pid: 2147483647, socketPath, scope: 'selection' })
      )
      expect(await readDiscoveryFile()).toBeNull()
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(socketPath, resolve)
      })
      expect(await readDiscoveryFile()).toMatchObject({ socketPath, scope: 'selection' })
    } finally {
      if (previous === undefined) delete process.env.OPENPENCIL_MCP_DISCOVERY_PATH
      else process.env.OPENPENCIL_MCP_DISCOVERY_PATH = previous
      if (server.listening) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
      }
      await rm(dir, { recursive: true, force: true })
    }
  }
)

// A sandbox can hide the server's PID and also refuse its socket; neither means the server is gone.
test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'keeps a server whose socket refuses access but whose TCP port answers',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'op-mcp-'))
    const locked = join(dir, 'locked')
    const path = join(dir, 'discovery.json')
    const previous = process.env.OPENPENCIL_MCP_DISCOVERY_PATH
    const http = createHttpServer((_request, response) => {
      response.end('{"status":"ok"}')
    })
    try {
      process.env.OPENPENCIL_MCP_DISCOVERY_PATH = path
      await mkdir(locked, { mode: 0o000 })
      await new Promise<void>((resolve) => {
        http.listen(0, '127.0.0.1', resolve)
      })
      const { port } = http.address() as AddressInfo
      const info = { ...VALID, pid: 2147483647, socketPath: join(locked, 'mcp.sock') }
      await writeFile(path, JSON.stringify({ ...info, httpPort: port }))
      expect(await readDiscoveryFile()).toMatchObject({ httpPort: port })
      // Without a port that answers, a refused socket is not enough to call the server alive.
      await new Promise<void>((resolve) => {
        http.close(() => resolve())
      })
      expect(await readDiscoveryFile()).toBeNull()
    } finally {
      if (previous === undefined) delete process.env.OPENPENCIL_MCP_DISCOVERY_PATH
      else process.env.OPENPENCIL_MCP_DISCOVERY_PATH = previous
      if (http.listening) http.close()
      await chmod(locked, 0o700).catch(() => undefined)
      await rm(dir, { recursive: true, force: true })
    }
  }
)

// A port another service took over answers, but not as the server does.
test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  "does not take another service on the server's port for the server",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'op-mcp-'))
    const locked = join(dir, 'locked')
    const path = join(dir, 'discovery.json')
    const previous = process.env.OPENPENCIL_MCP_DISCOVERY_PATH
    let reply = (response: ServerResponse) => {
      response.writeHead(404).end('{"status":"ok"}')
    }
    const http = createHttpServer((_request, response) => {
      reply(response)
    })
    try {
      process.env.OPENPENCIL_MCP_DISCOVERY_PATH = path
      await mkdir(locked, { mode: 0o000 })
      await new Promise<void>((resolve) => {
        http.listen(0, '127.0.0.1', resolve)
      })
      const { port } = http.address() as AddressInfo
      const info = { ...VALID, pid: 2147483647, socketPath: join(locked, 'mcp.sock') }
      await writeFile(path, JSON.stringify({ ...info, httpPort: port }))
      expect(await readDiscoveryFile()).toBeNull()
      reply = (response) => {
        response.end('<html>welcome</html>')
      }
      expect(await readDiscoveryFile()).toBeNull()
      reply = (response) => {
        response.end('{"status":"no_app"}')
      }
      expect(await readDiscoveryFile()).toMatchObject({ httpPort: port })
    } finally {
      if (previous === undefined) delete process.env.OPENPENCIL_MCP_DISCOVERY_PATH
      else process.env.OPENPENCIL_MCP_DISCOVERY_PATH = previous
      if (http.listening) http.close()
      await chmod(locked, 0o700).catch(() => undefined)
      await rm(dir, { recursive: true, force: true })
    }
  }
)

describe('parseDiscoveryInfo', () => {
  test('defaults disabledTools to an empty list and the scope to the document', () => {
    expect(parseDiscoveryInfo(JSON.stringify(VALID))).toEqual({
      ...VALID,
      disabledTools: [],
      scope: 'document'
    })
    expect(
      parseDiscoveryInfo(JSON.stringify({ ...VALID, disabledTools: ['eval'], scope: 'selection' }))
    ).toEqual({ ...VALID, disabledTools: ['eval'], scope: 'selection' })
  })

  test.each([
    ['malformed JSON', '{not json'],
    ['a non-object', '[]'],
    ['a non-string token', JSON.stringify({ ...VALID, authToken: 42 })],
    ['an empty socket path', JSON.stringify({ ...VALID, socketPath: '' })],
    ['an out-of-range port', JSON.stringify({ ...VALID, httpPort: 70_000 })],
    ['a non-positive pid', JSON.stringify({ ...VALID, pid: 0 })],
    ['non-string disabled tools', JSON.stringify({ ...VALID, disabledTools: [1] })]
  ])('rejects %s', (_label, raw) => {
    expect(parseDiscoveryInfo(raw)).toBeNull()
  })
})
