import { open, readdir, readFile, realpath, stat, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, extname, join, posix, win32 } from 'node:path'

import { chunk, compact, uniq } from 'es-toolkit'

import {
  chooseInstalledFace,
  describeInstalledFace,
  FACE_DESCRIPTION_TABLES,
  fontManager,
  hasDrawableOutlines,
  hasOnlyUndrawableFaces,
  type FontFileReader,
  type InstalledFace,
  readSfntFaces,
  readTableSubset,
  type SfntFace,
  standaloneFace,
  UnsupportedFontFormatError
} from '@open-pencil/core/text'
import { appendAll } from '@open-pencil/std/arrays'

/** Replaces the platform's font folders with these, separated as `PATH` is; empty for none. */
export const FONT_DIRS_ENV = 'OPENPENCIL_FONT_DIRS'

const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.ttc', '.otc'])
/** Font files read at once while listing, below any system's open-file limit. */
const SCAN_BATCH = 32
/** macOS keeps the fonts it downloads on demand, such as YuGothic, in these asset folders. */
const MACOS_FONT_ASSETS = '/System/Library/AssetsV2'
const MACOS_FONT_ASSET_PREFIX = 'com_apple_MobileAsset_Font'

/** Where an installed face lies: its font file and its place in it. */
export interface FaceLocation {
  path: string
  face: SfntFace
}

/** A face an installed font file draws, by the names and traits the file gives it. */
export type InstalledFileFace = InstalledFace<FaceLocation>

async function macOSFontAssetDirectories(): Promise<string[]> {
  const entries = await readdir(MACOS_FONT_ASSETS).catch(() => [])
  return entries
    .filter((entry) => entry.startsWith(MACOS_FONT_ASSET_PREFIX))
    .map((entry) => posix.join(MACOS_FONT_ASSETS, entry))
}

/** The user's home folder, or none where the system cannot say, as in a container without one. */
function homeFolder(): string | null {
  try {
    return homedir()
  } catch {
    return null
  }
}

/** The folders a platform installs fonts in, or the ones `OPENPENCIL_FONT_DIRS` names. */
export async function systemFontDirectories(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: () => string | null = homeFolder
): Promise<string[]> {
  const configured = env[FONT_DIRS_ENV]
  if (configured !== undefined) return compact(configured.split(delimiter))
  // Read only when a platform folder needs it, and an empty variable counts as unset (XDG).
  const user = home()
  if (platform === 'darwin') {
    return compact([
      '/System/Library/Fonts',
      '/Library/Fonts',
      user && posix.join(user, 'Library', 'Fonts'),
      ...(await macOSFontAssetDirectories())
    ])
  }
  if (platform === 'win32') {
    return compact([
      win32.join(env.WINDIR || 'C:\\Windows', 'Fonts'),
      env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')
    ])
  }
  const dataHome = env.XDG_DATA_HOME || (user && posix.join(user, '.local', 'share'))
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')
  return uniq(
    compact([
      user && posix.join(user, '.fonts'),
      ...compact([dataHome, ...dataDirs]).map((dir) => posix.join(dir, 'fonts'))
    ])
  )
}

/**
 * Errors that say a folder or link is not there to follow, which a machine without it rightly
 * has: missing, closed to this user, or a link that leads back to itself.
 */
const MISSING_FOLDER_CODES = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP'])

/**
 * `missing` for a folder or link that is missing or closed to this user; any other failure,
 * such as `EIO`, is thrown, so the listing is not kept and the next font asked for lists again.
 */
function unlessMissing<T>(missing: T): (error: unknown) => T {
  return (error) => {
    if (error instanceof Error && 'code' in error && MISSING_FOLDER_CODES.has(String(error.code))) {
      return missing
    }
    throw error
  }
}

/**
 * The font files in a folder and its subfolders, by path. Linked folders are followed, as Linux
 * font packages often link theirs into `/usr/share/fonts`, and each folder is read once, so a
 * link back up the tree ends.
 */
async function fontFiles(directory: string, visited = new Set<string>()): Promise<string[]> {
  const real = await realpath(directory).catch(unlessMissing(null))
  if (!real || visited.has(real)) return []
  visited.add(real)
  const entries = await readdir(directory, { withFileTypes: true }).catch(unlessMissing([]))
  const files: string[] = []
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(directory, entry.name)
    const isDirectory =
      entry.isDirectory() ||
      (entry.isSymbolicLink() &&
        (await stat(path).catch(unlessMissing(null)))?.isDirectory() === true)
    if (isDirectory) appendAll(files, await fontFiles(path, visited))
    else if (FONT_EXTENSIONS.has(extname(entry.name).toLowerCase())) files.push(path)
  }
  return files
}

function fileReader(file: FileHandle, size: number): FontFileReader {
  return {
    size,
    async read(position, length) {
      const bytes = new Uint8Array(length)
      const { bytesRead } = await file.read(bytes, 0, length, position)
      return bytesRead === length ? bytes : null
    }
  }
}

/** The faces a font file draws; none when it cannot be read as a font. */
export async function readInstalledFaces(path: string): Promise<InstalledFileFace[]> {
  const file = await open(path).catch(() => null)
  if (!file) return []
  try {
    const reader = fileReader(file, (await file.stat()).size)
    const described: InstalledFileFace[] = []
    for (const face of await readSfntFaces(reader)) {
      const subset = await readTableSubset(reader, face, FACE_DESCRIPTION_TABLES)
      const traits = subset && describeInstalledFace(subset)
      if (traits) {
        described.push({ ...traits, drawable: hasDrawableOutlines(face), handle: { path, face } })
      }
    }
    return described
  } catch {
    // A file that names itself a font but is cut short or malformed draws nothing.
    return []
  } finally {
    await file.close()
  }
}

/** Every face the font files in `directories` draw, in folder order and then by path. */
export async function listInstalledFaces(
  directories: readonly string[]
): Promise<InstalledFileFace[]> {
  // One record of the folders read, so a folder linked from two places is listed once.
  const visited = new Set<string>()
  const paths: string[] = []
  for (const directory of directories) appendAll(paths, await fontFiles(directory, visited))
  const faces: InstalledFileFace[] = []
  for (const batch of chunk(paths, SCAN_BATCH)) {
    appendAll(faces, (await Promise.all(batch.map(readInstalledFaces))).flat())
  }
  return faces
}

let installed: Promise<InstalledFileFace[]> | null = null

function installedFaces(): Promise<InstalledFileFace[]> {
  installed ??= systemFontDirectories()
    .then(listInstalledFaces)
    .catch((error: unknown) => {
      // A listing that failed is tried again on the next font asked for.
      installed = null
      throw error
    })
  return installed
}

/** The data of the installed face for a family and style, standing alone if it is in a collection. */
export async function loadInstalledFont(
  faces: readonly InstalledFileFace[],
  family: string,
  style: string
): Promise<ArrayBuffer | null> {
  const face = chooseInstalledFace(
    faces.filter((candidate) => candidate.drawable),
    family,
    style
  )
  if (!face) {
    if (hasOnlyUndrawableFaces(faces, family)) throw new UnsupportedFontFormatError(family, style)
    return null
  }
  // A font removed or locked since the folders were listed loads nothing, as a missing one does.
  const data = await readFile(face.handle.path).catch(() => null)
  return data ? (standaloneFace(new Uint8Array(data), face.handle.face)?.buffer ?? null) : null
}

let systemFontsInstalled = false

/**
 * Lets the font manager draw the fonts installed on this machine, as the desktop app does: a
 * document set in a system font, such as Hiragino Sans on macOS, otherwise draws in a stand-in.
 * The folders are listed on the first font asked for, once per process.
 */
export function installSystemFonts(): void {
  if (systemFontsInstalled) return
  systemFontsInstalled = true
  fontManager.setHostFontLoader(async (family, style) =>
    loadInstalledFont(await installedFaces(), family, style)
  )
}
