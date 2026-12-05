/**
 * Orders `a` and `b` by UTF-16 code unit, as `Array.prototype.sort` does by default: the same on
 * every machine, unlike `localeCompare`, whose order follows the machine's locale and ICU version.
 * Use it for orders that are data (keys, IDs, timestamps, serialized output); sort lists people
 * read with `localeCompare` and their locale.
 */
export function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}
