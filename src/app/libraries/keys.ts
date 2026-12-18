/** Between the parts of a key: a character no ID, name, or path holds. */
const SEPARATOR = '\u0000'

/** One map or store key for the parts that name a thing, such as a library and its version. */
export function libraryKey(...parts: readonly string[]): string {
  return parts.join(SEPARATOR)
}

/** The parts `libraryKey` joined. */
export function libraryKeyParts(key: string): string[] {
  return key.split(SEPARATOR)
}
