import { invoke } from '@tauri-apps/api/core'
import { uniq } from 'es-toolkit'

import {
  type FontFileReader,
  headReader,
  type HostFontFamily,
  type InstalledFace,
  installedFamilies,
  installedPostScriptFace,
  loadInstalledFace,
  readInstalledFaces,
  type SfntFace
} from '@open-pencil/core/text'
import { type FontFaceStyle, normalizeFontFamily } from '@open-pencil/scene-graph/font-style'

/** A font file the platform lists, as `desktop/src/fonts/catalog.rs` lists it. */
interface FontFile {
  path: string
  size: number
}

/** An installed face, by the file that holds it and its place there. */
type SystemFace = InstalledFace<{ file: FontFile; face: SfntFace }>

/** A file's faces, and whether a read of it failed, so they may be incomplete. */
interface FileFaces {
  faces: SystemFace[]
  failed: boolean
}

/**
 * The faces read from each file so far, by path, until the installed fonts change. A file a
 * read failed for is read again next time: one listed before the fonts changed is no longer
 * listed (`read_font_file`), and a passing I/O failure would otherwise hide its faces.
 */
let fileFaces = new Map<string, Promise<FileFaces>>()
/** The faces of every file the platform lists, once all were read. */
let everyFace: Promise<SystemFace[]> | null = null

async function readRanges(
  path: string,
  ranges: [number, number][]
): Promise<Uint8Array<ArrayBuffer> | null> {
  const data = await invoke<ArrayBuffer>('read_font_file', { path, ranges }).catch(() => null)
  return data ? new Uint8Array(data) : null
}

/** Reads a listed file over IPC, its first 64 KiB in one read (`headReader`). */
function fileReader(file: FontFile, failed: () => void): FontFileReader {
  return headReader({
    size: file.size,
    async read(position, length) {
      // A malformed font asks for bytes past its end; that is no failure to read again.
      if (position + length > file.size) return null
      const bytes = await readRanges(file.path, [[position, length]])
      if (bytes?.byteLength === length) return bytes
      failed()
      return null
    }
  })
}

function facesOf(file: FontFile): Promise<FileFaces> {
  const key = `${file.path}|${file.size}`
  const cached = fileFaces.get(key)
  if (cached) return cached
  const faces = fileFaces
  let failed = false
  const reader = fileReader(file, () => {
    failed = true
  })
  const read = readInstalledFaces(reader, (face) => ({ file, face })).then((found) => {
    if (failed && faces.get(key) === read) faces.delete(key)
    return { faces: found, failed }
  })
  faces.set(key, read)
  return read
}

async function filesFaces(files: readonly FontFile[]): Promise<FileFaces> {
  const read = await Promise.all(files.map(facesOf))
  return { faces: read.flatMap((file) => file.faces), failed: read.some((file) => file.failed) }
}

function allFaces(): Promise<SystemFace[]> {
  if (!everyFace) {
    // A listing that failed, or missed a file it could not read, is asked again next time.
    const read: Promise<SystemFace[]> = invoke<FontFile[]>('font_files')
      .then(filesFaces)
      .then((listed) => {
        if (listed.failed && everyFace === read) everyFace = null
        return listed.faces
      })
    void read.catch(() => {
      if (everyFace === read) everyFace = null
    })
    everyFace = read
  }
  return everyFace
}

async function familyFaces(family: string): Promise<SystemFace[]> {
  const listed = await Promise.all(
    uniq([family, normalizeFontFamily(family)]).map((name) =>
      invoke<FontFile[]>('family_font_files', { family: name })
    )
  )
  return (await filesFaces(listed.flat())).faces
}

async function readFace({ file, face }: SystemFace['handle']) {
  const data = await readRanges(file.path, [[0, file.size]])
  return data?.byteLength === file.size ? { data, index: face.index } : null
}

/** Forgets the faces read, as after fonts were installed or removed. */
/**
 * The family the platform draws a CSS generic family in, as fontique lists it for Blitz
 * (`css_generic_family`), such as Helvetica for `sans-serif` on macOS; null for a family's own
 * name, and for a generic the platform names no family for.
 */
export function systemGenericFamily(name: string): Promise<string | null> {
  return invoke<string | null>('css_generic_family', { name }).catch(() => null)
}

export function forgetSystemFaces(): void {
  fileFaces = new Map()
  everyFace = null
}

/** The installed families for the font picker, read from every file the platform lists. */
export async function listSystemFonts(): Promise<HostFontFamily[]> {
  return installedFamilies(await allFaces())
}

/** The installed face a PostScript name names, among every listed file's, as the font picker reads them. */
export async function findSystemPostScriptFace(
  postscriptName: string
): Promise<FontFaceStyle | null> {
  return installedPostScriptFace(await allFaces(), postscriptName)
}

/**
 * The data of an installed face, as every host picks one (`loadInstalledFace`): among the faces
 * of the files the platform lists under the family first, and, only when none is it, among
 * every listed file's, where a face listed under another family whose font names it is found.
 */
export async function loadSystemFont(
  family: string,
  style = 'Regular'
): Promise<ArrayBuffer | null> {
  const listed = await loadInstalledFace(
    await familyFaces(family),
    family,
    style,
    readFace,
    'family'
  )
  return listed ?? loadInstalledFace(await allFaces(), family, style, readFace)
}
