import { isRecord } from '@open-pencil/std/records'

/** The name a module's default export goes by among its exports. */
export const DEFAULT_EXPORT = 'default'

/** The name a node of a syntax tree gives: an identifier's, or a string literal's value. */
function nameOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined
  if (typeof node.name === 'string') return node.name
  return typeof node.value === 'string' ? node.value : undefined
}

/** The names a declaration after `export` declares: a function's or class's, or each variable's. */
function declaredNames(declaration: unknown): string[] {
  if (!isRecord(declaration)) return []
  if (!Array.isArray(declaration.declarations)) return [nameOf(declaration.id)].flatMap(listed)
  return declaration.declarations.flatMap((each: unknown) =>
    isRecord(each) ? listed(nameOf(each.id)) : []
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
