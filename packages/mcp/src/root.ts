import { realpath, stat } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import path, { isAbsolute, parse, resolve } from 'node:path'

import { compact } from 'es-toolkit/array'

export function resolveMCPRoot(value: string | undefined, runtimePlatform = platform()): string {
  return value?.trim() || (runtimePlatform === 'win32' ? homedir() : process.cwd())
}

/**
 * The folders file tools may use, from `OPENPENCIL_MCP_ROOT`: one folder, or several separated
 * by the platform's path list separator (`:`, or `;` on Windows), as `PATH` lists them. Several
 * must all be absolute; a list that is not stops the server rather than widening access.
 */
export function readMCPRoots(
  env: NodeJS.ProcessEnv,
  paths: typeof path.win32 = path
): string | string[] {
  const entries = compact(
    (env.OPENPENCIL_MCP_ROOT ?? '').split(paths.delimiter).map((entry) => entry.trim())
  )
  if (entries.length <= 1) return resolveMCPRoot(entries[0])
  if (!entries.every((entry) => paths.isAbsolute(entry)))
    throw new Error('OPENPENCIL_MCP_ROOT must list absolute folders when it names several')
  return entries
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
