import { unzipSync, zipSync } from 'fflate'
import * as v from 'valibot'

import { loadFigDataCompressor, loadFigDataDecompressor } from '@open-pencil/kiwi/fig/container'
import {
  ByteBuffer,
  compileSchema,
  decodeBinarySchema,
  type RuntimeMessage
} from '@open-pencil/kiwi/schema-runtime'

import { pixsoVersionSchema, type PixsoVersion } from './schema'

export type { PixsoVersion } from './schema'

const PREFIX = new TextEncoder().encode('pixso-kw\x00\x02\rcompress:zstd')
const ZSTD = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd])
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024
const MAX_PAYLOAD_BYTES = 512 * 1024 * 1024
const MAX_MEMBERS = 8192
const SUPPORTED_KIWI_VERSIONS = new Set(['v10.01', 'v10.04'])

export interface PixsoArchive {
  readonly version: PixsoVersion
  readonly documentMember: string
  readonly schemaBytes: Uint8Array
  readonly message: RuntimeMessage
  /** All other archive members, including opaque media, thumbnails and original VERSION. */
  readonly members: ReadonlyMap<string, Uint8Array>
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  return prefix.every((byte, index) => bytes[index] === byte)
}

function validMember(name: string): boolean {
  return (
    !!name &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes(':') &&
    name !== '.' &&
    name !== '..' &&
    name !== '__proto__' &&
    name !== 'constructor' &&
    name !== 'prototype'
  )
}

function parseVersion(bytes: Uint8Array): PixsoVersion {
  return v.parse(
    v.pipe(v.string(), v.parseJson(), pixsoVersionSchema),
    new TextDecoder().decode(bytes)
  )
}

function messageCodec(schemaBytes: Uint8Array) {
  const buffer = new ByteBuffer(schemaBytes)
  const schema = decodeBinarySchema(buffer)
  if (buffer.offset !== schemaBytes.length) throw new Error('Unread Pixso schema bytes')
  if (schema.definitions[0]?.name === 'schemaInfo')
    throw new Error('Unnormalized Pixso resource schema is not an archive schema')
  const codec = compileSchema(schema, undefined, { preserveUnknownEnums: true })
  const root = codec.schema.definition('PixsoMsg')
  if (root.kind !== 'MESSAGE') throw new Error('Missing PixsoMsg message definition')
  return { codec: codec.schema, root }
}

/** Read a normalized Pixso ZIP archive. No application or network access. */
export async function readPixsoArchive(bytes: Uint8Array): Promise<PixsoArchive> {
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new Error('Pixso archive exceeds size limit')
  const names = new Set<string>()
  let size = 0
  const archive = unzipSync(bytes, {
    filter: (entry) => {
      if (!validMember(entry.name) || names.has(entry.name))
        throw new Error(`Invalid or duplicate Pixso member: ${entry.name}`)
      names.add(entry.name)
      size += entry.originalSize
      if (names.size > MAX_MEMBERS || size > MAX_ARCHIVE_BYTES)
        throw new Error('Pixso archive exceeds entry limits')
      return true
    }
  })
  const members = new Map(Object.entries(archive))
  const versionBytes = members.get('VERSION')
  const schemaBytes = members.get('pixso.binary')
  const documents = [...members.keys()].filter((name) => name.endsWith('.pix'))
  const documentMember = documents[0]
  if (!versionBytes || !schemaBytes || documents.length !== 1 || !documentMember)
    throw new Error('Expected VERSION, pixso.binary and exactly one native .pix member')
  const version = parseVersion(versionBytes)
  if (!SUPPORTED_KIWI_VERSIONS.has(version.kiwi_version))
    throw new Error(`Unsupported Pixso Kiwi version: ${version.kiwi_version}`)
  const native = members.get(documentMember)
  if (!native || !startsWith(native, PREFIX) || !startsWith(native.subarray(PREFIX.length), ZSTD))
    throw new Error('Invalid Pixso native header')
  const decompress = await loadFigDataDecompressor()
  const payload = decompress(native.subarray(PREFIX.length))
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error('Pixso message exceeds size limit')
  const { codec, root } = messageCodec(schemaBytes)
  const buffer = new ByteBuffer(payload)
  const message = codec.decode(root, buffer)
  if (buffer.offset !== payload.length) throw new Error('Unread Pixso message bytes')
  members.delete(documentMember)
  members.delete('pixso.binary')
  return { version, documentMember, schemaBytes, message, members }
}

/** Encode the edited Kiwi message with its original embedded schema, retaining other member bytes. */
export async function writePixsoArchive(document: PixsoArchive): Promise<Uint8Array> {
  const archive = new Map(document.members)
  if (
    !validMember(document.documentMember) ||
    !document.documentMember.endsWith('.pix') ||
    archive.has(document.documentMember) ||
    archive.has('pixso.binary') ||
    [...archive.keys()].some((name) => !validMember(name) || name.endsWith('.pix'))
  )
    throw new Error('Invalid Pixso archive member inventory')
  const versionBytes = archive.get('VERSION')
  const version = versionBytes && parseVersion(versionBytes)
  if (
    !version ||
    !SUPPORTED_KIWI_VERSIONS.has(version.kiwi_version) ||
    version.kiwi_version !== document.version.kiwi_version ||
    version.app_version !== document.version.app_version
  )
    throw new Error('Invalid or inconsistent Pixso VERSION member')
  if (archive.size + 2 > MAX_MEMBERS) throw new Error('Pixso archive exceeds entry limit')

  const { codec, root } = messageCodec(document.schemaBytes)
  const buffer = new ByteBuffer()
  codec.encode(root, document.message, buffer)
  const payload = buffer.toUint8Array()
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error('Pixso message exceeds size limit')
  const compress = await loadFigDataCompressor()
  const compressed = compress(payload)
  const native = new Uint8Array(PREFIX.length + compressed.length)
  native.set(PREFIX)
  native.set(compressed, PREFIX.length)
  archive.set(document.documentMember, native)
  archive.set('pixso.binary', document.schemaBytes)
  const size = [...archive.values()].reduce((sum, bytes) => sum + bytes.length, 0)
  if (size > MAX_ARCHIVE_BYTES) throw new Error('Pixso archive exceeds size limit')
  const output = zipSync(Object.fromEntries(archive), { level: 0, mtime: new Date(1980, 0, 1) })
  if (output.length > MAX_ARCHIVE_BYTES) throw new Error('Pixso archive exceeds size limit')
  return output
}
