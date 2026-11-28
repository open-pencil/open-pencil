import { invoke } from '@tauri-apps/api/core'
import { compact, uniq } from 'es-toolkit'

import {
  describeInstalledFace,
  type InstalledFace,
  loadInstalledFace,
  UnsupportedFontFormatError
} from '@open-pencil/core/text'
import { normalizeFontFamily } from '@open-pencil/scene-graph/font-style'

/** Where the desktop catalog lists a face; opaque here, and stale once the fonts change. */
interface FaceHandle {
  generation: number
  listed: string
  position: number
}

/** What `family_faces` in `desktop/src/fonts/mod.rs` answers. */
interface FamilyFaces {
  faces: { handle: FaceHandle; index: number; drawable: boolean }[]
  unsupported: boolean
}

/** A listed face's handle and its place in its file. */
interface SystemFace {
  handle: FaceHandle
  index: number
}

interface ListedFamily {
  faces: InstalledFace<SystemFace>[]
  unsupported: boolean
}

/** The faces read so far per family and listing, until the installed fonts change. */
const listings = new Map<string, Promise<ListedFamily>>()

async function readListing(family: string, elsewhere: boolean): Promise<ListedFamily> {
  const listed = await invoke<FamilyFaces>('family_faces', { family, elsewhere })
  const faces = await Promise.all(
    listed.faces.map(async ({ handle, index, drawable }) => {
      const tables = await invoke<ArrayBuffer>('face_description', { handle }).catch(() => null)
      const traits = tables && describeInstalledFace(tables)
      return traits && { ...traits, drawable, handle: { handle, index } }
    })
  )
  return { faces: compact(faces), unsupported: listed.unsupported }
}

function listing(family: string, elsewhere: boolean): Promise<ListedFamily> {
  const key = `${elsewhere ? 'elsewhere' : 'listed'}|${family}`
  let read = listings.get(key)
  if (!read) {
    read = readListing(family, elsewhere)
    // A failed read is asked again next time rather than kept.
    void read.catch(() => listings.delete(key))
    listings.set(key, read)
  }
  return read
}

async function familyListing(family: string, elsewhere: boolean): Promise<ListedFamily> {
  const read = await Promise.all(
    uniq([family, normalizeFontFamily(family)]).map((name) => listing(name, elsewhere))
  )
  return {
    faces: read.flatMap((listed) => listed.faces),
    unsupported: read.some((listed) => listed.unsupported)
  }
}

async function readFace({ handle, index }: SystemFace) {
  const data = await invoke<ArrayBuffer>('load_face', { handle }).catch(() => null)
  return data && data.byteLength > 0 ? { data: new Uint8Array(data), index } : null
}

/** Forgets the faces read, as after fonts were installed or removed. */
export function forgetSystemFaces(): void {
  listings.clear()
}

/**
 * The data of an installed face, as every host picks one (`loadInstalledFace`): among the faces
 * the platform lists under the family first, and, only when none is it, also among those listed
 * under another family whose font names it, which waits for the scan of every face's names.
 */
export async function loadSystemFont(
  family: string,
  style = 'Regular'
): Promise<ArrayBuffer | null> {
  let unsupported = false
  for (const elsewhere of [false, true]) {
    const listed = await familyListing(family, elsewhere)
    unsupported ||= listed.unsupported
    const data = await loadInstalledFace(listed.faces, family, style, readFace)
    if (data) return data
  }
  if (unsupported) throw new UnsupportedFontFormatError(family, style)
  return null
}
