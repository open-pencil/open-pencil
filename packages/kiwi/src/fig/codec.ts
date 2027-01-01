/** Encodes and decodes the Kiwi message a Figma document is saved as. */

import { compileSchema, encodeBinarySchema } from '../schema-runtime'
import { decompressFigKiwiData, isZstdCompressed, loadFigDataDecompressor } from './container'
import type { FigmaMessage, NodeChange } from './records'
import figmaSchema from './schema'

interface CompiledSchema {
  encodeMessage(message: unknown): Uint8Array
  decodeMessage(data: Uint8Array): unknown
  encodePaint(paint: unknown): Uint8Array
  encodeNodeChange(nodeChange: unknown): Uint8Array
}

let compiledSchema: CompiledSchema | null = null

/**
 * Initialize the codec (compiles Kiwi schema)
 */
export async function initCodec(): Promise<void> {
  if (compiledSchema) return
  await loadFigDataDecompressor()
  compiledSchema = compileSchema(figmaSchema) as CompiledSchema
}

export function getCompiledSchema() {
  if (!compiledSchema) throw new Error('Codec not initialized')
  return compiledSchema
}

export function getSchemaBytes(): Uint8Array {
  return encodeBinarySchema(figmaSchema)
}

/**
 * Decompress Zstd data (Bun native)
 */
export function decompress(data: Uint8Array): Uint8Array {
  if (!isZstdCompressed(data)) return data
  return decompressFigKiwiData(data)
}

/**
 * Encode a message with Figma's schema
 */
export function encodeMessage(message: FigmaMessage): Uint8Array {
  if (!compiledSchema) {
    throw new Error('Codec not initialized. Call initCodec() first.')
  }
  return compiledSchema.encodeMessage(message)
}

/**
 * Decode a message, decompressing it first when it is Zstd-compressed
 */
export function decodeMessage(data: Uint8Array): FigmaMessage {
  if (!compiledSchema) {
    throw new Error('Codec not initialized. Call initCodec() first.')
  }

  const decompressed = decompress(data)
  return compiledSchema.decodeMessage(decompressed) as FigmaMessage
}

export type {
  AssetRef,
  CodeComponentId,
  Effect,
  FigmaMessage,
  GridTrackOrder,
  GridTrackSize,
  GridTrackSizes,
  ImageSource,
  KiwiMatrix4,
  KiwiNumber,
  KiwiScene3d,
  KiwiTransform3d,
  KiwiTransformFn,
  KiwiTransformOrigin,
  NodeChange,
  Paint,
  ParentIndex,
  PluginData,
  PluginRelaunchData,
  StyleReference,
  TextLineData,
  VariableAliasValue,
  VariableAnyValue,
  VariableConsumptionEntry,
  VariableDataEntry,
  VariableDataValuesEntry,
  VideoSource
} from './records'

/**
 * Create a NODE_CHANGES message
 */
export function createNodeChangesMessage(
  sessionID: number,
  reconnectSequenceNumber: number,
  nodeChanges: NodeChange[],
  ackID = 1
): FigmaMessage {
  return {
    type: 'NODE_CHANGES',
    sessionID,
    ackID,
    reconnectSequenceNumber,
    nodeChanges
  }
}
