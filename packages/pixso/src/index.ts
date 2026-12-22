import { unzipSync, zipSync, type Unzipped } from 'fflate'
import * as v from 'valibot'

import { isZstdCompressed } from '@open-pencil/kiwi/fig'
import { decompressFigKiwiDataAsync, loadFigDataCompressor } from '@open-pencil/kiwi/fig/container'
import {
  ByteBuffer,
  compileSchemaTables,
  decodeBinarySchema,
  type RuntimeMessage
} from '@open-pencil/kiwi/schema-runtime'

const PREFIX = new TextEncoder().encode('pixso-kw\x00\x02\rcompress:zstd')
// Keep room for the decoded message and media copies alongside the entire unzipped archive.
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024
// ZIP counts members in 16 bits, and fflate writes a larger count as an archive nothing reopens.
const MAX_MEMBERS = 65_535
const versionSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    app_version: v.pipe(v.string(), v.nonEmpty()),
    kiwi_version: v.picklist(['v10.01', 'v10.04'], 'Unsupported Pixso VERSION')
  })
)

export interface PixsoArchive {
  readonly files: Unzipped
  readonly message: RuntimeMessage
}

function documentSchema(files: Unzipped) {
  if (!Object.hasOwn(files, 'VERSION')) throw new Error('Expected VERSION in Pixso archive')
  v.parse(versionSchema, new TextDecoder('utf-8', { fatal: true }).decode(files.VERSION))
  const [name, second] = Object.keys(files).filter((key) => key.endsWith('.pix'))
  if (!name || second) throw new Error('Expected exactly one native .pix member')
  if (!Object.hasOwn(files, 'pixso.binary'))
    throw new Error('Expected pixso.binary in Pixso archive')
  const bytes = files['pixso.binary']
  const buffer = new ByteBuffer(bytes)
  const schema = decodeBinarySchema(buffer)
  if (buffer.offset !== bytes.length) throw new Error('Unread Pixso schema bytes')
  if (schema.definitions[0]?.name === 'schemaInfo')
    throw new Error('Unnormalized Pixso resource schema is not an archive schema')
  const tables = compileSchemaTables(schema, undefined, { preserveUnknownEnums: true })
  const root = tables.definition('PixsoMsg')
  if (root.kind !== 'MESSAGE') throw new Error('Expected a PixsoMsg message')
  return { name, tables, root }
}

/** Read the original ZIP files and decode the document with its embedded Kiwi schema. */
export async function readPixsoArchive(bytes: Uint8Array): Promise<PixsoArchive> {
  let unpacked = 0
  const names = new Set<string>()
  const files = unzipSync(bytes, {
    filter: ({ name, compression, size, originalSize }) => {
      // fflate stores members by assignment on a plain object.
      if (name === '__proto__' || names.has(name))
        throw new Error('Invalid or duplicate Pixso member')
      names.add(name)
      if (compression === 0 && size !== originalSize) throw new Error('Invalid stored member size')
      unpacked += originalSize
      if (unpacked > MAX_UNPACKED_BYTES)
        throw new Error('Pixso archive exceeds unpacked size limit')
      return true
    }
  })
  const { name, tables, root } = documentSchema(files)
  const native = files[name]
  const compressed = native.subarray(PREFIX.length)
  if (!PREFIX.every((byte, index) => native[index] === byte) || !isZstdCompressed(compressed))
    throw new Error('Invalid Pixso native header')
  const payload = await decompressFigKiwiDataAsync(compressed)
  const buffer = new ByteBuffer(payload)
  const message = tables.decode(root, buffer)
  if (buffer.offset !== payload.length) throw new Error('Unread Pixso message bytes')
  return { files, message }
}

/** Replace only the document, leaving the caller's original ZIP files untouched. */
export async function writePixsoArchive({ files, message }: PixsoArchive): Promise<Uint8Array> {
  if (Object.keys(files).length > MAX_MEMBERS) throw new Error('Pixso archive has too many members')
  const { name, tables, root } = documentSchema(files)
  const buffer = new ByteBuffer()
  tables.encode(root, message, buffer)
  // Retain a snapshot of the other files before awaiting the compressor, including Buffer views.
  const output: Unzipped = {}
  let unpacked = PREFIX.length
  for (const [key, bytes] of Object.entries(files)) {
    if (key === name) continue
    if (key === '__proto__') throw new Error('Invalid Pixso member')
    unpacked += bytes.length
    if (unpacked > MAX_UNPACKED_BYTES) throw new Error('Pixso archive exceeds unpacked size limit')
    output[key] = new Uint8Array(bytes)
  }
  const compress = await loadFigDataCompressor()
  const compressed = compress(buffer.toUint8Array())
  if (unpacked + compressed.length > MAX_UNPACKED_BYTES)
    throw new Error('Pixso archive exceeds unpacked size limit')
  const native = new Uint8Array(PREFIX.length + compressed.length)
  native.set(PREFIX)
  native.set(compressed, PREFIX.length)
  output[name] = native
  return zipSync(output, { level: 0, mtime: new Date(1980, 0, 1) })
}
