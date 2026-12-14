import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { encodeBinarySchema, parseSchema } from '@open-pencil/kiwi/schema-runtime'
import { writePixsoArchive } from '@open-pencil/pixso'

import { pixLosses } from '#cli/commands/convert/pix'

const version = { app_version: 'test', kiwi_version: 'v10.04' }
const schemaBytes = encodeBinarySchema(
  parseSchema(`
  struct GUID { uint sessionID; uint localID; }
  struct Vec { float x; float y; }
  message Parent { GUID guid = 1; string position = 2; }
  message Node { GUID guid = 1; string type = 2; string name = 3; Parent parentIndex = 4; Vec size = 5; }
  message PixsoMsg { Node[] pixsoNodes = 1; }
`)
)
const cli = fileURLToPath(import.meta.resolve('#cli/index'))

async function run(...args: string[]) {
  const child = Bun.spawn([process.execPath, cli, 'convert', ...args], {
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text()
  ])
  return { code, stdout, stderr }
}

test('PIX conversion refuses known gaps by default and reports them when allowed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fig-pix-cli-'))
  try {
    const input = join(dir, 'input.pix')
    const output = join(dir, 'output.fig')
    const pix = await writePixsoArchive({
      version,
      schemaBytes,
      documentMember: 'document.pix',
      members: new Map([['VERSION', new TextEncoder().encode(JSON.stringify(version))]]),
      message: {
        pixsoNodes: [
          { guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT' },
          {
            guid: { sessionID: 0, localID: 1 },
            type: 'CANVAS',
            name: 'Example page',
            parentIndex: { guid: { sessionID: 0, localID: 0 }, position: 'A' }
          },
          {
            guid: { sessionID: 0, localID: 2 },
            type: 'RECTANGLE',
            name: 'Example box',
            parentIndex: { guid: { sessionID: 0, localID: 1 }, position: 'A' },
            size: { x: 32, y: 16 }
          },
          {
            guid: { sessionID: 0, localID: 3 },
            type: 'BRUSH',
            parentIndex: { guid: { sessionID: 0, localID: 1 }, position: 'B' }
          }
        ]
      }
    })
    await Bun.write(input, pix)
    const refused = await run(input, '-f', 'fig', '-o', output)
    expect(refused.code).toBe(1)
    expect(refused.stderr).toContain('--allow-partial')
    expect(await Bun.file(output).exists()).toBe(false)
    const converted = await run(input, '-f', 'fig', '-o', output, '--allow-partial')
    expect(converted.code).toBe(0)
    expect(converted.stderr).toContain('layer:BRUSH')
    const before = await Bun.file(output).arrayBuffer()
    await initCodec()
    const records = parseFigBuffer(before).nodeChanges
    expect(records).toContainEqual(
      expect.objectContaining({ type: 'RECTANGLE', name: 'Example box', size: { x: 32, y: 16 } })
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('partial mode permits unmapped shadow blending, not malformed paint or unresolved style addresses', () => {
  const diagnostic = (kind: string) => [{ kind, count: 1, examples: [] }]
  expect(() => pixLosses(diagnostic('effect-blend-mode'), false)).toThrow('--allow-partial')
  expect(pixLosses(diagnostic('effect-blend-mode'), true)).toEqual(['effect-blend-mode: 1'])
  for (const kind of ['invalid-shadow', 'invalid-gradient-stop', 'unresolved-text-fill-style']) {
    expect(() => pixLosses(diagnostic(kind), true)).toThrow(`Cannot convert PIX: ${kind}`)
  }
})

test('requires a separate schema and refuses a direction with extensions reversed', async () => {
  const noSchema = await run('input.fig', '-f', 'pix', '-o', 'output.pix')
  expect(noSchema.code).toBe(1)
  expect(noSchema.stderr).toContain('--pix-schema')
  const reverse = await run('input.fig', '-f', 'fig', '-o', 'output.pix')
  expect(reverse.code).toBe(1)
  expect(reverse.stderr).toContain('cannot be written')
})
