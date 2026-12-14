import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

import {
  ByteBuffer,
  compileSchemaTables,
  decodeBinarySchema
} from '@open-pencil/kiwi/schema-runtime'

// Fingerprint of the supported normalized v10.04 type dictionary, not of any design.
const V1004_SCHEMA_SHA256 = 'cdb88e19e3ac602985630d029616daea0bc3026618cbbe1aa51d5aacefad83bf'
const MAX_SCHEMA_BYTES = 1024 * 1024

export function compileTargetSchema(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_SCHEMA_BYTES)
    throw new Error('Expected normalized Pixso binary schema bytes')
  const schemaBytes = Uint8Array.from(bytes)
  const buffer = new ByteBuffer(schemaBytes)
  const schema = decodeBinarySchema(buffer)
  if (buffer.offset !== schemaBytes.length || schema.definitions[0]?.name === 'schemaInfo')
    throw new Error('Expected normalized Pixso schema only, without trailing bytes')
  const table = compileSchemaTables(schema)
  if (
    table.definition('PixsoMsg').kind !== 'MESSAGE' ||
    table.definition('PixsoNode').kind !== 'MESSAGE'
  )
    throw new Error('Expected a PixsoMsg and PixsoNode message schema')
  return { schemaBytes, table }
}

export type TargetSchema = ReturnType<typeof compileTargetSchema>

export function selectTargetSchema(bytes: Uint8Array): TargetSchema {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length === 0 ||
    bytes.length > MAX_SCHEMA_BYTES ||
    bytesToHex(sha256(bytes)) !== V1004_SCHEMA_SHA256
  )
    throw new Error(
      `Expected normalized v10.04 Pixso schema-only bytes (SHA-256 ${V1004_SCHEMA_SHA256})`
    )
  return compileTargetSchema(bytes)
}
