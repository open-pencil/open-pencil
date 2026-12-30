import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

import { chunk } from 'es-toolkit'
import { parseAst, type ViteDevServer } from 'vite'

import { DEFAULT_CODE_EXPORT } from '@open-pencil/scene-graph/code-components'
import { isRecord } from '@open-pencil/std/records'

/** The name a node of a syntax tree gives: an identifier's, or a string literal's value. */
function nameOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined
  if (typeof node.name === 'string') return node.name
  return typeof node.value === 'string' ? node.value : undefined
}

/** The nodes of `list` that are there: an array pattern leaves a hole as `null`. */
const nodes = (list: unknown): unknown[] => (Array.isArray(list) ? list : [])

/**
 * The names a binding target gives variables: an identifier's own, or each one a pattern that
 * takes an object or array apart binds, however deep.
 */
function boundNames(target: unknown): string[] {
  if (!isRecord(target)) return []
  switch (target.type) {
    case 'ObjectPattern':
      return nodes(target.properties).flatMap(boundNames)
    case 'ArrayPattern':
      return nodes(target.elements).flatMap(boundNames)
    case 'Property':
      return boundNames(target.value)
    case 'RestElement':
      return boundNames(target.argument)
    case 'AssignmentPattern':
      return boundNames(target.left)
    default:
      return listed(nameOf(target))
  }
}

/** The names a declaration after `export` declares: a function's or class's, or each variable's. */
function declaredNames(declaration: unknown): string[] {
  if (!isRecord(declaration)) return []
  if (!Array.isArray(declaration.declarations)) return listed(nameOf(declaration.id))
  return declaration.declarations.flatMap((each: unknown) =>
    isRecord(each) ? boundNames(each.id) : []
  )
}

const listed = (name: string | undefined): string[] => (name === undefined ? [] : [name])

/**
 * The names a module exports, its default as `default`, read from its syntax tree as ESTree
 * writes it. What it exports from another module whole (`export * from`) is not among them:
 * only that module says what those are.
 */
export function exportedNames(program: unknown): string[] {
  if (!isRecord(program) || !Array.isArray(program.body)) return []
  return program.body.flatMap((statement: unknown): string[] => {
    if (!isRecord(statement)) return []
    if (statement.type === 'ExportDefaultDeclaration') return [DEFAULT_CODE_EXPORT]
    if (statement.type !== 'ExportNamedDeclaration') return []
    const specifiers = Array.isArray(statement.specifiers) ? statement.specifiers : []
    return [
      ...declaredNames(statement.declaration),
      ...specifiers.flatMap((each: unknown) =>
        isRecord(each) ? listed(nameOf(each.exported)) : []
      )
    ]
  })
}

const STARTS_UPPERCASE = /^\p{Lu}/u

/**
 * Whether a module may export a component by `name`: its default export, or a name that starts
 * with a capital, as JSX and Vue templates both need of a component they name.
 */
export function namesComponent(name: string): boolean {
  return name === DEFAULT_CODE_EXPORT || STARTS_UPPERCASE.test(name)
}

/** The names `code` may export components by; none from code that does not parse. */
function componentNames(code: string): string[] {
  try {
    return exportedNames(parseAst(code)).filter(namesComponent)
  } catch {
    return []
  }
}

/** Whether `module` names a file under the project at `root`, and nothing else of the server's. */
const ofProject = (root: string, module: string) =>
  module.startsWith('/') &&
  !/[?#\0]/.test(module) &&
  resolve(root, module.slice(1)).startsWith(root + sep)

/** How many modules the server reads the exports of at a time. */
const EXPORTS_AT_A_TIME = 16

/**
 * Reads which names the project's modules may export components by, from each module as the
 * server transforms it, which is JavaScript whatever it was written in. A module is read again
 * only once the server has transformed it again.
 */
export function createExportsReader(server: ViteDevServer) {
  const read = new Map<string, { etag: string | undefined; names: string[] }>()
  const root = resolve(server.config.root)

  async function namesOf(module: string): Promise<string[]> {
    if (!ofProject(root, module)) return []
    // A module that does not compile now offers nothing until it does.
    const transformed = await server.transformRequest(module).catch(() => null)
    if (!transformed) return []
    const known = read.get(module)
    if (known?.etag !== undefined && known.etag === transformed.etag) return known.names
    // A development plugin may export names of its own from a module, as one that keeps a
    // router's files refreshing does: a component is one the module's file itself names.
    const source = await readFile(resolve(root, module.slice(1)), 'utf8').catch(() => '')
    const names = componentNames(transformed.code).filter(
      (name) => name === DEFAULT_CODE_EXPORT || source.includes(name)
    )
    read.set(module, { etag: transformed.etag, names })
    return names
  }

  return async (modules: readonly string[]): Promise<Record<string, string[]>> => {
    const exported: Record<string, string[]> = {}
    for (const some of chunk([...modules], EXPORTS_AT_A_TIME)) {
      const names = await Promise.all(some.map(namesOf))
      for (const [index, module] of some.entries()) exported[module] = names[index]
    }
    return exported
  }
}
