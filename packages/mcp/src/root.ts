import { realpath, stat } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import { isAbsolute, parse, resolve } from 'node:path'

import * as v from 'valibot'

export function resolveMCPRoot(value: string | undefined, runtimePlatform = platform()): string {
  return value?.trim() || (runtimePlatform === 'win32' ? homedir() : process.cwd())
}

const rootsSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.pipe(v.string(), v.check(isAbsolute))),
  v.nonEmpty()
)

/** The explicit list replaces the legacy directory; invalid configuration never widens access. */
export function readMCPRoots(env: NodeJS.ProcessEnv): string | string[] {
  if (env.OPENPENCIL_MCP_ROOTS === undefined) return resolveMCPRoot(env.OPENPENCIL_MCP_ROOT)
  const roots = v.safeParse(rootsSchema, env.OPENPENCIL_MCP_ROOTS)
  if (!roots.success)
    throw new Error(
      'OPENPENCIL_MCP_ROOTS must be a non-empty JSON array of absolute directory paths'
    )
  return roots.output
}

/** Pin explicit directories once, not a symlink's possibly different destination on each request. */
export async function canonicalRoots(roots: readonly string[]): Promise<string[]> {
  if (!roots.length) throw new Error('No MCP roots configured')
  return Promise.all(
    roots.map(async (root) => {
      if (!isAbsolute(root)) throw new Error('MCP roots must be absolute')
      const dir = await realpath(root)
      if (dir === parse(dir).root || !(await stat(dir)).isDirectory())
        throw new Error('MCP roots must be directories below the filesystem root')
      return dir
    })
  )
}

/** A legacy directory, or the canonical directories captured at server startup. */
export type MCPRoots = string | readonly string[]

export function normalizedRoots(roots: MCPRoots | null | undefined): MCPRoots | null {
  return typeof roots === 'string' ? (roots ? resolve(roots) : null) : (roots ?? null)
}
