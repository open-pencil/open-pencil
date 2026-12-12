import { dirname, isAbsolute, normalize, relative, resolve } from 'pathe'

/**
 * How a document at `documentPath` names the library file at `libraryPath`: from the document's
 * folder, so the two move together, or absolute where no relative path exists, as between Windows
 * drives, or while the document has no folder yet. Always with `/` between folders.
 */
export function libraryFileReference(documentPath: string | null, libraryPath: string): string {
  if (!documentPath) return normalize(libraryPath)
  // No relative path leads from one network share to another, or between a share and a drive.
  if (uncRoot(documentPath) !== uncRoot(libraryPath)) return normalize(libraryPath)
  const path = relative(dirname(documentPath), libraryPath)
  // Between drives the path stays absolute; a folder named like a drive, `C:`, only reads as one.
  return isAbsolute(path) && path !== normalize(libraryPath) ? `./${path}` : path
}

/** The `//server/share` a Windows network path starts with, which pathe does not keep. */
function uncRoot(path: string): string | null {
  return /^\/\/[^/]+\/[^/]+/.exec(normalize(path))?.[0] ?? null
}

/** The library file a document at `documentPath` names; null for a relative name it can't place. */
export function resolveLibraryFile(documentPath: string | null, reference: string): string | null {
  if (isAbsolute(reference)) return normalize(reference)
  if (!documentPath) return null
  const root = uncRoot(documentPath)
  if (!root) return resolve(dirname(documentPath), reference)
  // Resolved inside the share, which `..` never leaves.
  return root + resolve(dirname(normalize(documentPath)).slice(root.length) || '/', reference)
}

/**
 * `reference` as the same document names its library once at `toPath` instead, or once it has no
 * path again, which names the file absolutely.
 */
export function rebaseLibraryFile(
  reference: string,
  fromPath: string | null,
  toPath: string | null
): string {
  const target = resolveLibraryFile(fromPath, reference)
  return target ? libraryFileReference(toPath, target) : reference
}
