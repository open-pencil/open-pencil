import { unzipSync, zipSync } from 'fflate'
import * as v from 'valibot'

import { isZstdCompressed } from '@open-pencil/kiwi/fig'
import { decompressFigKiwiDataAsync, loadFigDataCompressor } from '@open-pencil/kiwi/fig/container'
import {
  ByteBuffer,
  compileSchemaTables,
  decodeBinarySchema,
  TYPE,
  validateSchema,
  type RuntimeMessage
} from '@open-pencil/kiwi/schema-runtime'

const PREFIX = new TextEncoder().encode('pixso-kw\x00\x02\rcompress:zstd')
const MAX_BYTES = 512 * 1024 * 1024
const MAX_MEMBERS = 8192
const versionSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    app_version: v.pipe(v.string(), v.nonEmpty()),
    kiwi_version: v.pipe(
      v.string(),
      v.check(
        (version) => version === 'v10.01' || version === 'v10.04',
        'Unsupported Pixso VERSION'
      )
    )
  })
)

export type PixsoVersion = v.InferOutput<typeof versionSchema>

export interface PixsoArchive {
  readonly version: PixsoVersion
  readonly documentMember: string
  readonly schemaBytes: Uint8Array
  readonly message: RuntimeMessage
  /** Original VERSION, media, thumbnails and any other opaque files. */
  readonly members: ReadonlyMap<string, Uint8Array>
}

function validMember(name: string): boolean {
  return (
    name.length > 0 &&
    !name.includes('\0') &&
    !/[\\/:]/.test(name) &&
    name !== '.' &&
    name !== '..' &&
    name !== '__proto__' &&
    name !== 'constructor' &&
    name !== 'prototype'
  )
}

function readVersion(bytes: Uint8Array | undefined): PixsoVersion {
  if (!bytes) throw new Error('Expected VERSION in Pixso archive')
  return v.parse(versionSchema, new TextDecoder('utf-8', { fatal: true }).decode(bytes))
}

function messageSchema(bytes: Uint8Array) {
  const buffer = new ByteBuffer(bytes)
  const schema = decodeBinarySchema(buffer)
  if (buffer.offset !== bytes.length) throw new Error('Unread Pixso schema bytes')
  if (schema.definitions[0]?.name === 'schemaInfo')
    throw new Error('Unnormalized Pixso resource schema is not an archive schema')
  validateSchema(schema)
  const tables = compileSchemaTables(schema, undefined, { preserveUnknownEnums: true })
  for (const definition of tables.definitions) {
    if (!Object.hasOwn(TYPE, definition.kind) || tables.definition(definition.name) !== definition)
      throw new Error('Invalid or duplicate Pixso schema definition')
    for (const field of definition.fields) {
      if (
        field.name === '__proto__' ||
        (definition.kind === 'MESSAGE' && (!field.id || definition.byId[field.id] !== field))
      )
        throw new Error('Invalid or duplicate Pixso schema field')
    }
  }
  const root = tables.definition('PixsoMsg')
  if (root.kind !== 'MESSAGE') throw new Error('Expected a PixsoMsg message')
  return { tables, root }
}

/** Read a normalized .pix archive using its embedded Kiwi schema. */
export async function readPixsoArchive(bytes: Uint8Array): Promise<PixsoArchive> {
  if (bytes.length > MAX_BYTES) throw new Error('Pixso archive exceeds size limit')
  const names = new Set<string>()
  let unpacked = 0
  const entries = unzipSync(bytes, {
    filter: ({ name, size, originalSize }) => {
      if (!validMember(name) || names.has(name))
        throw new Error('Invalid or duplicate Pixso member')
      names.add(name)
      unpacked += Math.max(size, originalSize)
      if (names.size > MAX_MEMBERS || unpacked > MAX_BYTES)
        throw new Error('Pixso archive exceeds entry limits')
      return true
    }
  })
  const members = new Map(Object.entries(entries))
  const version = readVersion(entries.VERSION)
  const schemaBytes = members.get('pixso.binary')
  if (!schemaBytes) throw new Error('Expected pixso.binary in Pixso archive')
  const [documentMember, second] = [...members.keys()].filter((name) => name.endsWith('.pix'))
  if (!documentMember || second) throw new Error('Expected exactly one native .pix member')
  const native = entries[documentMember]
  const compressed = native.subarray(PREFIX.length)
  if (!PREFIX.every((byte, index) => native[index] === byte) || !isZstdCompressed(compressed))
    throw new Error('Invalid Pixso native header')
  const { tables, root } = messageSchema(schemaBytes)
  const payload = await decompressFigKiwiDataAsync(compressed)
  if (payload.length > MAX_BYTES) throw new Error('Pixso message exceeds size limit')
  const buffer = new ByteBuffer(payload)
  const message = tables.decode(root, buffer)
  if (buffer.offset !== payload.length) throw new Error('Unread Pixso message bytes')
  members.delete(documentMember)
  members.delete('pixso.binary')
  return { version, documentMember, schemaBytes, message, members }
}

/** Encode the edited message, retaining the original schema and other member bytes. */
export async function writePixsoArchive(archive: PixsoArchive): Promise<Uint8Array> {
  const { documentMember, message, members, version } = archive
  if (members.size + 2 > MAX_MEMBERS) throw new Error('Pixso archive exceeds entry limit')
  if (!validMember(documentMember) || !documentMember.endsWith('.pix'))
    throw new Error('Invalid Pixso document member')
  // Own the bytes we validate: callers can mutate even a readonly map's values while we await zstd.
  const entries: Record<string, Uint8Array> = {}
  let size = archive.schemaBytes.length
  for (const [name, bytes] of members) {
    if (!validMember(name) || name.endsWith('.pix') || name === 'pixso.binary')
      throw new Error('Invalid Pixso archive member')
    size += bytes.length
    if (size > MAX_BYTES) throw new Error('Pixso archive exceeds size limit')
    entries[name] = new Uint8Array(bytes)
  }
  const original = readVersion(entries.VERSION)
  if (
    original.kiwi_version !== version.kiwi_version ||
    original.app_version !== version.app_version
  )
    throw new Error('Inconsistent Pixso VERSION member')

  const schemaBytes = new Uint8Array(archive.schemaBytes)
  const { tables, root } = messageSchema(schemaBytes)
  const buffer = new ByteBuffer()
  tables.encode(root, message, buffer)
  if (buffer.length > MAX_BYTES) throw new Error('Pixso message exceeds size limit')
  const compress = await loadFigDataCompressor()
  const compressed = compress(buffer.toUint8Array())
  if (size + PREFIX.length + compressed.length > MAX_BYTES)
    throw new Error('Pixso archive exceeds size limit')
  const native = new Uint8Array(PREFIX.length + compressed.length)
  native.set(PREFIX)
  native.set(compressed, PREFIX.length)
  entries[documentMember] = native
  entries['pixso.binary'] = schemaBytes
  const output = zipSync(entries, { level: 0, mtime: new Date(1980, 0, 1) })
  if (output.length > MAX_BYTES) throw new Error('Pixso archive exceeds size limit')
  return output
}
