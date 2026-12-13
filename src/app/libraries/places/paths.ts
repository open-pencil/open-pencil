import { dirname, isAbsolute, normalize, relative, resolve } from 'pathe'

/**
 * Stands in for a backslash in a macOS or Linux path while pathe reads it: there a backslash is a
 * character a file name may hold, which pathe would read as a Windows folder separator.
 */
const BACKSLASH = '\uE000'

/** Whether `path` is a Windows one: on a drive, or a network share's. */
function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || /^[\\/]{2}/.test(path)
}

/**
 * How the paths of a document at `anchor` are read: on macOS or Linux a backslash is kept as a
 * character, standing in for it while pathe reads the path; on Windows it is a folder separator,
 * as pathe reads it.
 */
function backslashes(anchor: string | null) {
  const literal = anchor !== null && anchor.startsWith('/') && !isWindowsPath(anchor)
  return {
    keep: (path: string) => (literal ? path.replaceAll('\\', BACKSLASH) : path),
    restore: (path: string) => (literal ? path.replaceAll(BACKSLASH, '\\') : path)
  }
}

/**
 * How a document at `documentPath` names the library file at `libraryPath`: from the document's
 * folder, so the two move together, or absolute where no relative path exists, as between Windows
 * drives, or while the document has no folder yet. Always with `/` between folders.
 */
export function libraryFileReference(documentPath: string | null, libraryPath: string): string {
  const { keep, restore } = backslashes(documentPath ?? libraryPath)
  return restore(referenceFrom(documentPath && keep(documentPath), keep(libraryPath)))
}

function referenceFrom(documentPath: string | null, libraryPath: string): string {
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
  const { keep, restore } = backslashes(documentPath ?? reference)
  const resolved = resolveFrom(documentPath && keep(documentPath), keep(reference))
  return resolved && restore(resolved)
}

function resolveFrom(documentPath: string | null, reference: string): string | null {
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
