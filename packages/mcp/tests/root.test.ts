import { describe, expect, test } from 'bun:test'
import { homedir } from 'node:os'
import { delimiter, parse, resolve, win32 } from 'node:path'

import { canonicalRoots, readMCPRoots, resolveMCPRoot } from '#mcp/root'

describe('root list', () => {
  test('reads one folder as before and several as a path list', () => {
    expect(readMCPRoots({ OPENPENCIL_MCP_ROOT: 'single' })).toBe('single')
    expect(readMCPRoots({ OPENPENCIL_MCP_ROOT: ` ${resolve('one')}${delimiter}` })).toBe(
      resolve('one')
    )
    const paths = [resolve('one'), resolve('designs, shared')]
    expect(readMCPRoots({ OPENPENCIL_MCP_ROOT: paths.join(delimiter) })).toEqual(paths)
    // Windows lists with `;`, so a drive letter's colon stays part of its path.
    expect(readMCPRoots({ OPENPENCIL_MCP_ROOT: 'C:\\a;D:\\b' }, win32)).toEqual(['C:\\a', 'D:\\b'])
    expect(() =>
      readMCPRoots({ OPENPENCIL_MCP_ROOT: [resolve('one'), 'relative'].join(delimiter) })
    ).toThrow('OPENPENCIL_MCP_ROOT')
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
