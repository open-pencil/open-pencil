import type { ESTree } from '@oxlint/plugins'

/** Names the global object goes by, whose members are globals too. */
export const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(['globalThis', 'window', 'self'])

/** The member a fixed property access names: `object.name` or `object['name']`. */
export function staticMemberName(node: ESTree.MemberExpression): string | null {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name
  if (node.computed && node.property.type === 'Literal' && typeof node.property.value === 'string')
    return node.property.value
  return null
}

/**
 * What a property's key spells: an identifier's name or a literal's value. The caller rules out a
 * computed identifier, `[name]`, which spells a variable rather than the key.
 */
export function staticPropertyKey(key: ESTree.PropertyKey) {
  if (key.type === 'Identifier') return key.name
  if (key.type === 'Literal') return key.value
  return null
}
