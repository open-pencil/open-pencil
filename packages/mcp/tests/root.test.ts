import { describe, expect, test } from 'bun:test'
import { homedir } from 'node:os'
import { parse, resolve } from 'node:path'

import { canonicalRoots, readMCPRoots, resolveMCPRoot } from '#mcp/root'

describe('explicit root list', () => {
  test('only falls back when absent', () => {
    const legacy = { OPENPENCIL_MCP_ROOT: 'legacy' }
    expect(readMCPRoots(legacy)).toBe('legacy')
    const paths = [resolve('one'), resolve('two')]
    expect(readMCPRoots({ ...legacy, OPENPENCIL_MCP_ROOTS: JSON.stringify(paths) })).toEqual(paths)
    for (const invalid of [
      '',
      '[',
      'null',
      '{}',
      '[]',
      '[1]',
      JSON.stringify([...paths, 'relative'])
    ]) {
      expect(() => readMCPRoots({ ...legacy, OPENPENCIL_MCP_ROOTS: invalid })).toThrow(
        'OPENPENCIL_MCP_ROOTS'
      )
    }
  })
  test('rejects broad and missing directories', async () => {
    await expect(canonicalRoots([process.cwd(), parse(process.cwd()).root])).rejects.toThrow()
    await expect(canonicalRoots([resolve('does-not-exist-' + process.pid)])).rejects.toThrow()
  })
})

describe('resolveMCPRoot', () => {
  test('honors an explicit root', () => {
    expect(resolveMCPRoot(' /designs ')).toBe('/designs')
  })

  test('uses the home directory on Windows', () => {
    expect(resolveMCPRoot(undefined, 'win32')).toBe(homedir())
  })
})
