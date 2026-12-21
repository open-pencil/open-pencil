import {
  chooseInstalledFace,
  describeInstalledFace,
  FACE_DESCRIPTION_TABLES,
  hasOnlyUndrawableFaces,
  type InstalledFace,
  type InstalledFaceScope
} from '#core/text/font/installed/faces'
import {
  type FontFileReader,
  hasDrawableOutlines,
  memoryFontReader,
  readSfntFaces,
  readTableSubset,
  type SfntFace,
  standaloneFace
} from '#core/text/font/installed/sfnt'
import { UnsupportedFontFormatError } from '#core/text/font/sources'

/**
 * The faces a font file draws, by their own names and traits, each with the handle `handle`
 * makes for it; none when the file cannot be read as a font. Every host lists installed files
 * through this, whether it reads them from disk or over IPC.
 */
export async function readInstalledFaces<Handle>(
  reader: FontFileReader,
  handle: (face: SfntFace) => Handle
): Promise<InstalledFace<Handle>[]> {
  try {
    const described: InstalledFace<Handle>[] = []
    for (const face of await readSfntFaces(reader)) {
      const subset = await readTableSubset(reader, face, FACE_DESCRIPTION_TABLES)
      const traits = subset && describeInstalledFace(subset)
      if (traits)
        described.push({ ...traits, drawable: hasDrawableOutlines(face), handle: handle(face) })
    }
    return described
  } catch {
    // A file that names itself a font but is cut short or malformed draws nothing.
    return []
  }
}

/**
 * The data of the installed face for a family and style, standing alone if its file is a
 * collection, as every host loads one: the face `chooseInstalledFace` picks among the drawable
 * ones, read through `read`, which gives its file's data and its place in it, or `null` for a
 * file gone since it was listed. `null` too when the face read there is another. A family
 * installed only in outlines the renderer cannot draw throws `UnsupportedFontFormatError`, so
 * it is reported rather than taken as missing. Only a full catalog can use a shortened
 * variable-family name, whether to load a face or to report an unsupported format.
 */
export async function loadInstalledFace<Handle>(
  faces: readonly InstalledFace<Handle>[],
  family: string,
  style: string,
  read: (handle: Handle) => Promise<{ data: Uint8Array<ArrayBuffer>; index: number } | null>,
  scope: InstalledFaceScope = 'catalog'
): Promise<ArrayBuffer | null> {
  const face = chooseInstalledFace(
    faces.filter((candidate) => candidate.drawable),
    family,
    style,
    scope
  )
  if (!face) {
    if (hasOnlyUndrawableFaces(faces, family, scope))
      throw new UnsupportedFontFormatError(family, style)
    return null
  }
  const file = await read(face.handle)
  if (!file) return null
  const located = (await readSfntFaces(memoryFontReader(file.data))).find(
    (candidate) => candidate.index === file.index
  )
  const data = located && standaloneFace(file.data, located)?.buffer
  if (!data) return null
  // A file replaced since it was listed may hold another face at that place: it is not drawn
  // under this face's names, and the caller falls back to its next source.
  const loaded = describeInstalledFace(data)
  return loaded?.family === face.family && loaded.style === face.style ? data : null
}
