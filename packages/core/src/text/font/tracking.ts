import { fontTableView } from '#core/text/font/variation'

/** Where `trak` keeps its horizontal tracking data, past its version and format. */
const HORIZONTAL_DATA_OFFSET = 6
/** A track's record: its value, its name, and where its value at each size starts. */
const TRACK_RECORD_SIZE = 8
/** `head`'s units per em. */
const UNITS_PER_EM_OFFSET = 18

function fixed(view: DataView, offset: number): number {
  return view.getInt32(offset) / 0x10000
}

/** The normal track's value at each size the table lists, in font units, smallest size first. */
function normalTrack(trak: DataView): { size: number; value: number }[] | null {
  const data = trak.getUint16(HORIZONTAL_DATA_OFFSET)
  if (data === 0) return null
  const tracks = trak.getUint16(data)
  const sizes = trak.getUint16(data + 2)
  const sizeTable = trak.getUint32(data + 4)
  for (let track = 0; track < tracks; track++) {
    const record = data + 8 + track * TRACK_RECORD_SIZE
    if (fixed(trak, record) !== 0) continue
    const values = trak.getUint16(record + 6)
    return Array.from({ length: sizes }, (_, index) => ({
      size: fixed(trak, sizeTable + index * 4),
      value: trak.getInt16(values + index * 2)
    }))
  }
  return null
}

/** `track`'s value at `size`: between two listed sizes in proportion, beyond them the nearest. */
function trackAt(track: readonly { size: number; value: number }[], size: number): number {
  const first = track.at(0)
  const last = track.at(-1)
  if (!first || !last) return 0
  if (size <= first.size) return first.value
  if (size >= last.size) return last.value
  const after = track.findIndex((entry) => entry.size >= size)
  const below = track[after - 1]
  const above = track[after]
  return (
    below.value + ((above.value - below.value) * (size - below.size)) / (above.size - below.size)
  )
}

/**
 * How much the font's own `trak` table spaces text set at `fontSize` apart, as a fraction of its
 * size: the normal track at that size, as CoreText adds it to each glyph's advance, and HarfBuzz
 * when given the size. Apple's fonts carry one, which tightens SF as it grows. Null for a font
 * without one, or one too short to read.
 */
export function fontTracking(data: ArrayBuffer, fontSize: number): number | null {
  const trak = fontTableView(data, 'trak')
  const head = fontTableView(data, 'head')
  if (!trak || !head) return null
  try {
    const track = normalTrack(trak)
    const unitsPerEm = head.getUint16(UNITS_PER_EM_OFFSET)
    if (!track || unitsPerEm === 0) return null
    return trackAt(track, fontSize) / unitsPerEm
  } catch (error) {
    // An offset past the table's end, as a damaged font has.
    if (error instanceof RangeError) return null
    throw error
  }
}
