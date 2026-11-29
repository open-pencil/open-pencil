import { invoke } from '@tauri-apps/api/core'
import { uniq } from 'es-toolkit'

import {
  type FontFileReader,
  headReader,
  type HostFontFamily,
  type InstalledFace,
  installedFamilies,
  loadInstalledFace,
  readInstalledFaces,
  type SfntFace
} from '@open-pencil/core/text'
import { normalizeFontFamily } from '@open-pencil/scene-graph/font-style'

/** A font file the platform lists, as `desktop/src/fonts/catalog.rs` lists it. */
interface FontFile {
  path: string
  size: number
}

/** An installed face, by the file that holds it and its place there. */
type SystemFace = InstalledFace<{ file: FontFile; face: SfntFace }>

/** The faces read from each file so far, by path, until the installed fonts change. */
let fileFaces = new Map<string, Promise<SystemFace[]>>()
/** The faces of every file the platform lists, once listed. */
let everyFace: Promise<SystemFace[]> | null = null

async function readRanges(
  path: string,
  ranges: [number, number][]
): Promise<Uint8Array<ArrayBuffer> | null> {
  const data = await invoke<ArrayBuffer>('read_font_file', { path, ranges }).catch(() => null)
  return data ? new Uint8Array(data) : null
}

/** Reads a listed file over IPC, its first 64 KiB in one read (`headReader`). */
function fileReader(file: FontFile): FontFileReader {
  return headReader({
    size: file.size,
    async read(position, length) {
      const bytes = await readRanges(file.path, [[position, length]])
      return bytes?.byteLength === length ? bytes : null
    }
  })
}

function facesOf(file: FontFile): Promise<SystemFace[]> {
  const key = `${file.path}|${file.size}`
  let read = fileFaces.get(key)
  if (!read) {
    read = readInstalledFaces(fileReader(file), (face) => ({ file, face }))
    fileFaces.set(key, read)
  }
  return read
}

async function filesFaces(files: readonly FontFile[]): Promise<SystemFace[]> {
  return (await Promise.all(files.map(facesOf))).flat()
}

function allFaces(): Promise<SystemFace[]> {
  if (!everyFace) {
    const read = invoke<FontFile[]>('font_files').then(filesFaces)
    // A failed listing is asked again next time rather than kept.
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
  return filesFaces(listed.flat())
}

async function readFace({ file, face }: SystemFace['handle']) {
  const data = await readRanges(file.path, [[0, file.size]])
  return data?.byteLength === file.size ? { data, index: face.index } : null
}

/** Forgets the faces read, as after fonts were installed or removed. */
export function forgetSystemFaces(): void {
  fileFaces = new Map()
  everyFace = null
}

/** The installed families for the font picker, read from every file the platform lists. */
export async function listSystemFonts(): Promise<HostFontFamily[]> {
  return installedFamilies(await allFaces())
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
  const listed = await loadInstalledFace(await familyFaces(family), family, style, readFace)
  return listed ?? loadInstalledFace(await allFaces(), family, style, readFace)
}
