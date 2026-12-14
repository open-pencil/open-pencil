import { deepStrictEqual } from 'node:assert'

import { parseFigBuffer, type FigParseResult } from '@open-pencil/fig'
import { loadFigDataDecompressor } from '@open-pencil/kiwi/fig/container'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { readPixsoArchive, writePixsoArchive } from '../index'
import * as compat from './fig/compat.mjs'
import { completeSlotInstanceCaches, verifyInactiveSlotCaches } from './fig/slot/cache/index.mjs'
import * as slots from './fig/slot/lower.mjs'
import { fillStyleOnlyRootSnapshots } from './fill-snapshots.mjs'
import { addresses } from './paths.mjs'
import { project } from './project.mjs'
import { selectTargetSchema, type TargetSchema } from './target-schema'

interface ConversionOptions {
  /** Solve placement checks on the scratch graph without depending on Core at runtime. */
  computeLayout: (graph: SceneGraph, frameId: string) => void
  /** Permit known projection limitations, but not projection errors or unsupported Slot shapes. */
  diagnostic?: boolean
}

export type FigSource = Pick<FigParseResult, 'nodeChanges' | 'blobs' | 'images' | 'thumbnailPNG'>

/** Internal FIG → PIX prototype. The second input is only a target schema, never an archive. */
export async function convertFigToPixso(
  figBytes: Uint8Array,
  targetSchemaBytes: Uint8Array,
  options: ConversionOptions
) {
  const target = selectTargetSchema(targetSchemaBytes)
  return writeFigProjection(await decodeFigSource(figBytes), target, options)
}

export async function decodeFigSource(bytes: Uint8Array): Promise<FigSource> {
  const owned = Uint8Array.from(bytes)
  await loadFigDataDecompressor()
  const source = parseFigBuffer(owned.buffer)
  if (source.kind !== 'design') throw new Error('Expected a FIG design')
  return source
}

/** The prepared-schema stage can also be exercised with a source-built test dictionary. */
export async function writeFigProjection(
  source: FigSource,
  target: TargetSchema,
  { diagnostic = false, computeLayout }: ConversionOptions
) {
  const document = { nodeChanges: structuredClone(source.nodeChanges) }
  const references = compat.materializeComponentReferences(document)
  const values = compat.materializeComponentValues(document)
  let lowered
  try {
    lowered = slots.lowerSlotContent(document)
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'UNSUPPORTED_SLOT_CONTENT' ||
      !('errors' in error) ||
      !Array.isArray(error.errors)
    )
      throw error
    const verified = await verifyInactiveSlotCaches(document, error.errors)
    if (!verified.proofs.length) throw error
    lowered = slots.lowerSlotContent(document, verified)
  }
  const cache = await completeSlotInstanceCaches(document, lowered, computeLayout)

  const paths = addresses(document.nodeChanges)
  if (paths.stats.unresolved.override > 0) {
    throw new Error('Unresolved authored override addresses. No output was written.')
  }
  if (!diagnostic && paths.stats.unresolved.cache > 0) {
    throw new Error(
      'Unresolved derived cache paths. Use --allow-partial to permit known limitations.'
    )
  }
  const { audit, archive } = project(
    { ...source, nodeChanges: document.nodeChanges },
    paths,
    target,
    {
      diagnostic,
      mappings: lowered.mappings
    }
  )
  const paintSnapshots = fillStyleOnlyRootSnapshots(archive.message.pixsoNodes)
  const pix = await writePixsoArchive(archive)
  deepStrictEqual(await readPixsoArchive(pix), archive, 'Projected PIX did not round-trip exactly')
  return {
    pix,
    audit: {
      projection: audit,
      paths: paths.stats,
      unresolvedPaths: paths.unresolved,
      pathDiagnostics: paths.diagnostics,
      slots: lowered,
      cache,
      paintSnapshots,
      materializedReferences: references.changedValues,
      materializedValues: values.changedValues
    }
  }
}
