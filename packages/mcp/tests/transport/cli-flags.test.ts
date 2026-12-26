import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import packageJSON from '../../package.json' with { type: 'json' }

const ENTRY = Bun.resolveSync('#mcp/index', import.meta.dir)
const SERVER = Bun.resolveSync('#mcp/server', import.meta.dir)

/** Runs the HTTP entry with the MCP server module mocked to fail if it gets loaded. */
async function runEntry(args: string[]) {
  const directory = await mkdtemp(join(tmpdir(), 'op-mcp-cli-'))
  const preload = join(directory, 'block-server.ts')
  await writeFile(
    preload,
    `import { mock } from 'bun:test'\n` +
      `mock.module(${JSON.stringify(SERVER)}, () => {\n` +
      `  throw new Error('The MCP server was loaded')\n` +
      `})\n`
  )
  try {
    const child = Bun.spawn(['bun', '--preload', preload, ENTRY, ...args], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe'
    })
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ])
    return { stdout, stderr, exitCode }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('--version prints the package version without loading the MCP server', async () => {
  const { stdout, stderr, exitCode } = await runEntry(['--version'])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  expect(stdout).toBe(`${packageJSON.version}\n`)
})

test('--help lists the options without loading the MCP server', async () => {
  const { stdout, stderr, exitCode } = await runEntry(['--help'])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  expect(stdout).toContain('openpencil-mcp-http')
  expect(stdout).toContain('--version')
})
