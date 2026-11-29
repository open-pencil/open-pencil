/**
 * Byte-level reading of installed font files, independent of how a host lists or opens them:
 * a face's table directory, a font of a few of its tables, and a collection face standing alone.
 */

const COLLECTION_TAG = 'ttcf'
const OFFSET_TABLE_SIZE = 12
const TABLE_RECORD_SIZE = 16
/** A collection's face count is a 32-bit field; real collections hold a handful of faces. */
const MAX_COLLECTION_FACES = 0xffff
/** The versions a single font's table directory starts with: TrueType, CFF, and Apple's `true`. */
const SFNT_VERSIONS = new Set([0x00010000, 0x4f54544f, 0x74727565])
/** The tables a renderer draws outlines from; Apple's `hvgl` (PingFang on macOS 15) is not one. */
const OUTLINE_TABLES = new Set(['glyf', 'CFF ', 'CFF2'])

/** Reads a font file in pieces, so listing a system's fonts never holds a whole file. */
export interface FontFileReader {
  /** The file's length in bytes. */
  size: number
  /** `length` bytes from `position`, or `null` when the file holds fewer. */
  read(position: number, length: number): Promise<Uint8Array<ArrayBuffer> | null>
}

/** Reads font data already in memory, as a file is read in pieces. */
export function memoryFontReader(data: Uint8Array<ArrayBuffer>): FontFileReader {
  return {
    size: data.byteLength,
    read: async (position, length) =>
      position + length <= data.byteLength ? data.subarray(position, position + length) : null
  }
}

/** The bytes `headReader` reads at once: a file's table directories nearly always lie in them. */
const HEAD_SIZE = 64 * 1024

/**
 * A reader that reads the file's first 64 KiB in one read and answers the reads inside them
 * from it, for a host where each read is a round trip, such as the desktop app's IPC: listing
 * a file's faces then takes one read, and its description tables usually one more each.
 */
export function headReader(reader: FontFileReader): FontFileReader {
  const headSize = Math.min(reader.size, HEAD_SIZE)
  let head: Promise<Uint8Array<ArrayBuffer> | null> | null = null
  return {
    size: reader.size,
    async read(position, length) {
      if (position + length > headSize) return reader.read(position, length)
      head ??= reader.read(0, headSize)
      return (await head)?.slice(position, position + length) ?? null
    }
  }
}

/** A table a face lists: its tag and where its bytes lie in the file. */
export interface TableRecord {
  tag: string
  offset: number
  length: number
}

/** One face of a font file: its position in a collection, its table directory's offset, and its tables. */
export interface SfntFace {
  index: number
  offset: number
  tables: TableRecord[]
}

function tagAt(view: DataView, offset: number): string {
  let tag = ''
  for (let i = 0; i < 4; i++) tag += String.fromCharCode(view.getUint8(offset + i))
  return tag
}

async function readView(reader: FontFileReader, position: number, length: number) {
  const bytes = await reader.read(position, length)
  return bytes?.byteLength === length ? new DataView(bytes.buffer, bytes.byteOffset) : null
}

/**
 * The table records of the directory at the start of `view`, or `null` when the view ends
 * before them. Callers decide what a record pointing past the file means for them.
 */
export function tableRecords(view: DataView): TableRecord[] | null {
  if (view.byteLength < OFFSET_TABLE_SIZE) return null
  const count = view.getUint16(4)
  if (OFFSET_TABLE_SIZE + count * TABLE_RECORD_SIZE > view.byteLength) return null
  return Array.from({ length: count }, (_, i) => {
    const record = OFFSET_TABLE_SIZE + i * TABLE_RECORD_SIZE
    return {
      tag: tagAt(view, record),
      offset: view.getUint32(record + 8),
      length: view.getUint32(record + 12)
    }
  })
}

/**
 * The tables a face's directory lists, or `null` when it is not a font's directory, names a
 * table twice, or names one beyond the end of the file, so no read later sizes a buffer by a
 * length the file lacks or reads one table many times.
 */
async function readTableDirectory(
  reader: FontFileReader,
  offset: number
): Promise<TableRecord[] | null> {
  const header = await readView(reader, offset, OFFSET_TABLE_SIZE)
  if (!header || !SFNT_VERSIONS.has(header.getUint32(0))) return null
  const size = OFFSET_TABLE_SIZE + header.getUint16(4) * TABLE_RECORD_SIZE
  const directory = await readView(reader, offset, size)
  const tables = directory && tableRecords(directory)
  if (!tables) return null
  if (new Set(tables.map((table) => table.tag)).size !== tables.length) return null
  return tables.every((table) => table.offset + table.length <= reader.size) ? tables : null
}

/**
 * The faces a font file holds, one or each of a collection's, from their table directories
 * alone: a system's fonts run to gigabytes, so the tables themselves are read only when needed.
 */
export async function readSfntFaces(reader: FontFileReader): Promise<SfntFace[]> {
  const header = await readView(reader, 0, OFFSET_TABLE_SIZE)
  if (!header) return []
  let offsets = [0]
  if (tagAt(header, 0) === COLLECTION_TAG) {
    const count = header.getUint32(8)
    if (count > MAX_COLLECTION_FACES) return []
    const list = await readView(reader, OFFSET_TABLE_SIZE, count * 4)
    if (!list) return []
    const headerEnd = OFFSET_TABLE_SIZE + count * 4
    // A face's directory comes after the collection's header, never inside it.
    offsets = Array.from({ length: count }, (_, i) => list.getUint32(i * 4))
    if (offsets.some((offset) => offset < headerEnd)) return []
  }
  const faces: SfntFace[] = []
  for (const [index, offset] of offsets.entries()) {
    const tables = await readTableDirectory(reader, offset)
    if (tables) faces.push({ index, offset, tables })
  }
  return faces
}

/** Whether the face stores outlines in a table the renderer draws. */
export function hasDrawableOutlines(face: SfntFace): boolean {
  return face.tables.some((table) => OUTLINE_TABLES.has(table.tag))
}

/**
 * A font of only the face's tables that `tags` names, read from the file, for the readers that
 * take a whole font, such as `fontFaceName` and `fontAxes`.
 */
export async function readTableSubset(
  reader: FontFileReader,
  face: SfntFace,
  tags: readonly string[]
): Promise<ArrayBuffer | null> {
  const tables = face.tables.filter((table) => tags.includes(table.tag))
  const directorySize = OFFSET_TABLE_SIZE + tables.length * TABLE_RECORD_SIZE
  let at = directorySize
  const placed = tables.map((table) => {
    const start = at
    // Each table starts on a four-byte boundary, as the format asks.
    at += Math.ceil(table.length / 4) * 4
    return { ...table, at: start }
  })
  const font = new Uint8Array(at)
  const view = new DataView(font.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, tables.length)
  for (const [i, table] of placed.entries()) {
    const record = OFFSET_TABLE_SIZE + i * TABLE_RECORD_SIZE
    for (let c = 0; c < 4; c++) view.setUint8(record + c, table.tag.charCodeAt(c))
    view.setUint32(record + 8, table.at)
    view.setUint32(record + 12, table.length)
    const bytes = await reader.read(table.offset, table.length)
    if (bytes?.byteLength !== table.length) return null
    font.set(bytes, table.at)
  }
  return font.buffer
}

/**
 * Font data whose first table directory is the face's, which renderers that read only a
 * collection's first face (CanvasKit) accept. A collection's table offsets count from the start
 * of the file, so the tables stay where they are.
 */
export function standaloneFace(
  data: Uint8Array<ArrayBuffer>,
  face: SfntFace
): Uint8Array<ArrayBuffer> | null {
  if (face.offset === 0) return data
  const size = OFFSET_TABLE_SIZE + face.tables.length * TABLE_RECORD_SIZE
  if (face.offset + size > data.byteLength) return null
  // The directory written at the start must not land on a table the face reads.
  if (face.tables.some((table) => table.offset < size)) return null
  const standalone = data.slice()
  standalone.copyWithin(0, face.offset, face.offset + size)
  return standalone
}
