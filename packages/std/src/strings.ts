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

/** The combining dot above, which lower-casing Turkish `İ` by Unicode's default mapping leaves. */
const COMBINING_DOT_ABOVE = /̇/g

/**
 * `text` folded for a case-insensitive search that matches the same on every machine: lower case
 * by Unicode's default mapping, with Turkish dotted `İ` and dotless `ı` read as `i`, so `istanbul`
 * finds `İSTANBUL` and `ığdır` finds `IĞDIR` whatever the machine's locale.
 */
export function searchFold(text: string): string {
  return text.toLowerCase().replace(COMBINING_DOT_ABOVE, '').replaceAll('ı', 'i')
}
