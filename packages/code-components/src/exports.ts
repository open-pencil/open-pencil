import { isRecord } from '@open-pencil/std/records'

/** The name a module's default export goes by among its exports. */
export const DEFAULT_EXPORT = 'default'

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
    if (statement.type === 'ExportDefaultDeclaration') return [DEFAULT_EXPORT]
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
  return name === DEFAULT_EXPORT || STARTS_UPPERCASE.test(name)
}
