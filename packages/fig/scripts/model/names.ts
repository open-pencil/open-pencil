// Rust spellings of Kiwi schema names, shared by the model generator's parts.

export const ROOT = 'NodeChange'

const KEYWORDS = new Set(
  'as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try gen'.split(
    ' '
  )
)

export const PRIMITIVES: Record<string, string> = {
  bool: 'bool',
  byte: 'u8',
  int: 'i32',
  uint: 'u32',
  // Arithmetic on Kiwi's 32-bit floats is done in 64 bits, as the TypeScript reader does it.
  float: 'f64',
  string: 'String',
  int64: 'i64',
  uint64: 'u64'
}

/** `styleIdForFill` as `style_id_for_fill`, `symbolID` as `symbol_id`. */
export function snake(name: string): string {
  return (
    name
      // `characterStyleIDs` as one word `Ids`, `rotation3DValue` as `rotation3d`.
      .replace(/IDs/g, 'Ids')
      .replace(
        /(\d)([A-Z])(?=[A-Z][a-z]|$)/g,
        (_, digit: string, letter: string) => digit + letter.toLowerCase()
      )
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
  )
}

/** `PASS_THROUGH` as `PassThrough`. */
export function pascal(name: string): string {
  return name
    .toLowerCase()
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join('')
}

export function identifier(name: string): string {
  const field = snake(name)
  return KEYWORDS.has(field) ? `r#${field}` : field
}
