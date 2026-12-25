import { existsSync } from 'node:fs'
import { unlink, writeFile } from 'node:fs/promises'
import { createServer, type RequestListener, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import type { JSONRPCMessage } from '@modelcontextprotocol/server'

import { isRecord } from '@open-pencil/std/records'

import { createStdioRPCBridge } from '#mcp/stdio/bridge'
import { getDiscoveryPath } from '#mcp/transport/paths'

export type StdioBridge = ReturnType<typeof createStdioRPCBridge>

export const INITIALIZE: JSONRPCMessage = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' }
  }
}
export const LIST: JSONRPCMessage = { jsonrpc: '2.0', id: 2, method: 'tools/list' }

/** Writes the discovery file the bridge finds the server and its token through. */
export async function writeMockDiscovery(
  socketPath: string,
  authToken: string | null,
  httpPort = 0
): Promise<void> {
  await writeFile(
    await getDiscoveryPath(),
    JSON.stringify({
      pid: process.pid,
      socketPath,
      httpPort,
      authRequired: authToken !== null,
      authToken,
      version: '0.1.0-test',
      startedAt: new Date().toISOString()
    }),
    'utf-8'
  )
}

interface MockMCPServerOptions {
  /** Answers `/mcp`. */
  mcp: RequestListener
  /** Answers `/health` itself when it returns true. */
  interceptHealth?: (res: ServerResponse) => boolean
  sessionPolicy?: () => boolean | undefined
}

/** A server with the endpoints the bridge uses, on a Unix socket, or on a free TCP port. */
export function createMockMCPServer(
  listenAt: string | { host: string },
  { mcp, interceptHealth, sessionPolicy = () => true }: MockMCPServerOptions
): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      if (req.url === '/health' && req.method === 'GET') {
        if (interceptHealth?.(res)) return
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'ok', stdioSessionPolicy: sessionPolicy() }))
        return
      }
      if (req.url === '/mcp') {
        mcp(req, res)
        return
      }
      res.writeHead(404).end()
    })
    server.once('error', reject)
    const listening = () => {
      server.off('error', reject)
      resolve(server)
    }
    if (typeof listenAt === 'string') server.listen(listenAt, listening)
    else server.listen(0, listenAt.host, listening)
  })
}

/** The TCP port a mock server listens on. */
export function mockServerPort(server: Server): number {
  return (server.address() as AddressInfo).port
}

/** Closes a server, removing its socket file. */
export async function closeMockServer(server: Server | null, socketPath?: string): Promise<void> {
  if (!server) return
  await new Promise<void>((resolve) => {
    server.close(() => resolve())
  })
  if (socketPath && existsSync(socketPath)) await unlink(socketPath)
}

/**
 * Answers `/mcp` as a server that takes `authToken` and holds one session named `name`: another
 * token is refused, another session is not found, and every result says which server gave it.
 */
export function namedSession(name: string, authToken: string) {
  const statuses: number[] = []
  const mcp: RequestListener = (req, res) => {
    const session = req.headers['mcp-session-id']
    const answer = (status: number, body?: unknown) => {
      statuses.push(status)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(body === undefined ? undefined : JSON.stringify(body))
    }
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${authToken}`) return answer(401)
      if (session !== undefined && session !== name) return answer(404)
      const message = JSON.parse(Buffer.concat(chunks).toString()) as unknown
      const id = isRecord(message) ? message.id : undefined
      if (id === undefined) return answer(202)
      if (session === undefined) res.setHeader('mcp-session-id', name)
      answer(200, { jsonrpc: '2.0', id, result: { server: name } })
    })
  }
  return { mcp, statuses }
}

/** A bridge that has reached its server, or a failure when it never does. */
export function createReadyBridge(
  options: Omit<Parameters<typeof createStdioRPCBridge>[0], 'onReady'>
): Promise<StdioBridge> {
  const TIMEOUT_MS = 5_000
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      bridge.close()
      reject(new Error('Bridge never became ready'))
    }, TIMEOUT_MS)
    const bridge = createStdioRPCBridge({
      ...options,
      onReady: () => {
        clearTimeout(timer)
        resolve(bridge)
      }
    })
  })
}
