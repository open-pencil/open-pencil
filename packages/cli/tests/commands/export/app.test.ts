import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCommand } from 'citty'
import * as v from 'valibot'

import type { AutomationDocumentSummary } from '@open-pencil/core/tools'
import { removeDiscoveryFile, writeDiscoveryFile } from '@open-pencil/mcp/discovery'

import exportCommand from '#cli/commands/export/index'

const rpcRequestSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ command: v.string(), args: v.record(v.string(), v.unknown()) })
)

type RPCRequest = v.InferOutput<typeof rpcRequestSchema>

const DOCUMENT: AutomationDocumentSummary = {
  id: 'tab-1',
  name: 'Statements',
  kind: 'design',
  active: true,
  // The page on screen is not the first, so a default that took it would be seen.
  current_page_id: '0:2',
  current_page_name: 'Worklist',
  pages: [
    { id: '0:1', name: 'Dashboard' },
    { id: '0:2', name: 'Worklist' }
  ]
}

let server: Server
let requests: RPCRequest[] = []
let dir: string
let discoveryDir: string
const savedDiscoveryPath = process.env.OPENPENCIL_MCP_DISCOVERY_PATH

function reply({ command, args }: RPCRequest): unknown {
  if (command === 'list_documents') return { documents: [DOCUMENT] }
  if (command === 'tool' && args.name === 'export_code') {
    return {
      files: [
        { path: 'Card.tsx', content: 'export function Card() {}' },
        { path: 'assets/dot.png', content: 'AQID', encoding: 'base64' }
      ]
    }
  }
  if (command === 'tool') return { svg: '<svg/>' }
  return { base64: 'AQID' }
}

beforeAll(async () => {
  // Our own discovery file, so a running app's record is neither replaced nor removed.
  discoveryDir = await mkdtemp(join(tmpdir(), 'open-pencil-export-discovery-'))
  process.env.OPENPENCIL_MCP_DISCOVERY_PATH = join(discoveryDir, 'mcp.json')
  server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const body = v.parse(rpcRequestSchema, Buffer.concat(chunks).toString('utf-8'))
      requests.push(body)
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ ok: true, result: reply(body) }))
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  await writeDiscoveryFile({
    pid: process.pid,
    socketPath: null,
    httpPort: (server.address() as AddressInfo).port,
    authRequired: false,
    authToken: null,
    version: '0.0.0-test',
    startedAt: new Date().toISOString()
  })
})

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve())
  })
  await removeDiscoveryFile()
  if (savedDiscoveryPath === undefined) delete process.env.OPENPENCIL_MCP_DISCOVERY_PATH
  else process.env.OPENPENCIL_MCP_DISCOVERY_PATH = savedDiscoveryPath
  await rm(discoveryDir, { recursive: true, force: true })
})

beforeEach(async () => {
  requests = []
  dir = await mkdtemp(join(tmpdir(), 'open-pencil-export-app-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function lastRequest(command: string): RPCRequest | undefined {
  return requests.findLast((request) => request.command === command)
}

describe('export from the running app', () => {
  test('--page exports the named page, not the page on screen', async () => {
    await runCommand(exportCommand, {
      rawArgs: ['--page', 'Dashboard', '-o', join(dir, 'dashboard.png')]
    })

    expect(lastRequest('export')?.args).toMatchObject({ page_id: '0:1' })
  })

  test('--page-id exports that page', async () => {
    await runCommand(exportCommand, {
      rawArgs: ['--page-id', '0:2', '-o', join(dir, 'worklist.png')]
    })

    expect(lastRequest('export')?.args).toMatchObject({ page_id: '0:2' })
  })

  test('without a node or page, exports the first page, in the format and quality asked for', async () => {
    await runCommand(exportCommand, {
      rawArgs: ['-f', 'jpg', '-q', '40', '-o', join(dir, 'page.jpg')]
    })

    const args = lastRequest('export')?.args
    expect(args).toMatchObject({ page_id: '0:1', format: 'JPG', quality: 40 })
    expect(args).not.toHaveProperty('nodeIds')
  })

  test('--page targets the named page for vector formats', async () => {
    await runCommand(exportCommand, {
      rawArgs: ['--page', 'Worklist', '-f', 'svg', '-o', join(dir, 'worklist.svg')]
    })

    expect(lastRequest('tool')?.args).toMatchObject({ page_id: '0:2', name: 'export_svg' })
  })

  test('--node exports that layer from whichever page holds it', async () => {
    await runCommand(exportCommand, {
      rawArgs: ['--node', '1:23', '-o', join(dir, 'layer.png')]
    })

    const args = lastRequest('export')?.args
    expect(args).toMatchObject({ nodeIds: ['1:23'] })
    expect(args).not.toHaveProperty('page_id')
  })

  test('-f react writes the files export_code generates for the node', async () => {
    const output = join(dir, 'components')
    await runCommand(exportCommand, {
      rawArgs: ['-f', 'react', '--css', 'tailwind', '--node', '1:23', '-o', output]
    })

    expect(lastRequest('tool')?.args).toMatchObject({
      name: 'export_code',
      args: { ids: ['1:23'], framework: 'react', styling: 'tailwind' }
    })
    expect(await Bun.file(join(output, 'Card.tsx')).text()).toBe('export function Card() {}')
    expect(await Bun.file(join(output, 'assets/dot.png')).bytes()).toEqual(
      new Uint8Array([1, 2, 3])
    )
  })
})
