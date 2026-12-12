import { dirname, isAbsolute, normalize, relative, resolve } from 'pathe'

/**
 * How a document at `documentPath` names the library file at `libraryPath`: from the document's
 * folder, so the two move together, or absolute where no relative path exists, as between Windows
 * drives, or while the document has no folder yet. Always with `/` between folders.
 */
export function libraryFileReference(documentPath: string | null, libraryPath: string): string {
  if (!documentPath) return normalize(libraryPath)
  return relative(dirname(documentPath), libraryPath)
}

/** The library file a document at `documentPath` names; null for a relative name it can't place. */
export function resolveLibraryFile(documentPath: string | null, reference: string): string | null {
  if (isAbsolute(reference)) return normalize(reference)
  return documentPath ? resolve(dirname(documentPath), reference) : null
}

/** `reference` as the same document names its library once saved at `toPath` instead. */
export function rebaseLibraryFile(
  reference: string,
  fromPath: string | null,
  toPath: string
): string {
  const target = resolveLibraryFile(fromPath, reference)
  return target ? libraryFileReference(toPath, target) : reference
}
