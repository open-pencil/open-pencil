import { compact } from 'es-toolkit/array'
import { normalize, relative } from 'pathe'

import type { MCPDirectory } from '@/app/automation/mcp/preferences'

/** A listed folder as Settings shows it: under the innermost listed folder that holds it. */
export interface MCPFolderRow extends MCPDirectory {
  /** How many listed folders hold this one. */
  depth: number
  /** The path inside its parent, or the whole path when no listed folder holds it. */
  name: string
}

function parts(path: string): string[] {
  return compact(normalize(path).split('/'))
}

function holds(parent: string[], child: string[]): boolean {
  return parent.length < child.length && parent.every((part, index) => part === child[index])
}

/**
 * The folders in path order, each after the folder that holds it, so an inner folder, whose
 * switch decides for the files inside it, reads as part of the outer one.
 */
export function mcpFolderRows(directories: readonly MCPDirectory[]): MCPFolderRow[] {
  const entries = directories.map((directory) => ({ directory, parts: parts(directory.path) }))
  entries.sort((a, b) => {
    const length = Math.min(a.parts.length, b.parts.length)
    for (let index = 0; index < length; index++) {
      if (a.parts[index] !== b.parts[index]) return a.parts[index] < b.parts[index] ? -1 : 1
    }
    return a.parts.length - b.parts.length
  })
  return entries.map(({ directory, parts: own }) => {
    const parents = entries.filter((entry) => holds(entry.parts, own))
    const parent = parents.at(-1)
    return {
      ...directory,
      depth: parents.length,
      name: parent
        ? relative(normalize(parent.directory.path), normalize(directory.path))
        : directory.path
    }
  })
}
