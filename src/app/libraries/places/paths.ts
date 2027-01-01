import { dirname, isAbsolute, normalize, relative, resolve } from 'pathe'

/** The first and last of Unicode's private-use characters, which no text means anything by. */
const PRIVATE_USE: readonly [number, number] = [0xe000, 0xf8ff]

/** Whether `path` is a Windows one: on a drive, or a network share's. */
function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || /^[\\/]{2}/.test(path)
}

/** A private-use character none of `paths` holds, so it can stand in for another and be told apart. */
function absentCharacter(paths: readonly string[]): string {
  for (let code = PRIVATE_USE[0]; code <= PRIVATE_USE[1]; code++) {
    const character = String.fromCharCode(code)
    if (!paths.some((path) => path.includes(character))) return character
  }
  throw new Error('Every private-use character is in the path')
}

/**
 * How the paths of a document at `anchor` are read: on macOS or Linux a backslash is kept as a
 * character, standing in for it, by a character none of `paths` holds, while pathe reads them; on
 * Windows it is a folder separator, as pathe reads it.
 */
function backslashes(anchor: string | null, paths: readonly string[]) {
  const literal = anchor !== null && anchor.startsWith('/') && !isWindowsPath(anchor)
  if (!literal || !paths.some((path) => path.includes('\\'))) {
    return { keep: (path: string) => path, restore: (path: string) => path }
  }
  const standIn = absentCharacter(paths)
  return {
    keep: (path: string) => path.replaceAll('\\', standIn),
    restore: (path: string) => path.replaceAll(standIn, '\\')
  }
}

/**
 * How a document at `documentPath` names the library file at `libraryPath`: from the document's
 * folder, so the two move together, or absolute where no relative path exists, as between Windows
 * drives, or while the document has no folder yet. Always with `/` between folders.
 */
export function libraryFileReference(documentPath: string | null, libraryPath: string): string {
  const { keep, restore } = backslashes(documentPath ?? libraryPath, [
    documentPath ?? '',
    libraryPath
  ])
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
  const { keep, restore } = backslashes(documentPath ?? reference, [documentPath ?? '', reference])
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
