/**
 * The value a table over every member of one of Sketch's enumerations gives `value`. Sketch's
 * types list the members of formats up to 146; a file from a later format may hold one they do not
 * list, which takes `fallback`, as a member the table maps to undefined does.
 */
export function lookup<K extends number, V>(
  table: Record<K, V>,
  value: K | undefined,
  fallback: NonNullable<V>
): NonNullable<V> {
  if (value === undefined) return fallback
  const widened: Partial<Record<number, V>> = table
  return widened[value] ?? fallback
}
