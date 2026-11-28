import {
  chooseInstalledFace,
  hasOnlyUndrawableFaces,
  type InstalledFace
} from '#core/text/font/installed/faces'
import { memoryFontReader, readSfntFaces, standaloneFace } from '#core/text/font/installed/sfnt'
import { UnsupportedFontFormatError } from '#core/text/font/sources'

/**
 * The data of the installed face for a family and style, standing alone if its file is a
 * collection, as every host loads one: the face `chooseInstalledFace` picks among the drawable
 * ones, read through `read`, which gives its file's data and its place in it, or `null` for a
 * file gone since it was listed. A family installed only in outlines the renderer cannot draw
 * throws `UnsupportedFontFormatError`, so it is reported rather than taken as missing.
 */
export async function loadInstalledFace<Handle>(
  faces: readonly InstalledFace<Handle>[],
  family: string,
  style: string,
  read: (handle: Handle) => Promise<{ data: Uint8Array<ArrayBuffer>; index: number } | null>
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
  const file = await read(face.handle)
  if (!file) return null
  const located = (await readSfntFaces(memoryFontReader(file.data))).find(
    (candidate) => candidate.index === file.index
  )
  return located ? (standaloneFace(file.data, located)?.buffer ?? null) : null
}
