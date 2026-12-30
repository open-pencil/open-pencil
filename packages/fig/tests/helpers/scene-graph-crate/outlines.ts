import * as v from 'valibot'

import type { GeometryPath } from '@open-pencil/scene-graph'
import { transformGeometryBlob } from '@open-pencil/scene-graph/copy'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { appendAll } from '@open-pencil/std/arrays'

/** Whether a layer field holds outlines. */
export function isOutlineField(field: string): field is 'fillGeometry' | 'strokeGeometry' {
  return field === 'fillGeometry' || field === 'strokeGeometry'
}

const crateOutlinesSchema = v.array(
  v.object({
    windingRule: v.picklist(['NONZERO', 'EVENODD']),
    commandsBlob: v.number(),
    transform: v.optional(v.tuple(Array.from({ length: 6 }, () => v.number())))
  })
)

/**
 * How far two coordinates may be apart for each unit of their outline's extent. The reader writes
 * 32-bit floats after each move or stretch, and the crate once, after all of them.
 */
const TOLERANCE = 1e-6

function commandsOf(blob: Uint8Array): { commands: number[]; coordinates: number[] } {
  const commands: number[] = []
  const coordinates: number[] = []
  readGeometryBlob(blob, (command, coords) => {
    commands.push(command)
    appendAll(coordinates, coords)
  })
  return { commands, coordinates }
}

function sameOutline(reader: Uint8Array, crate: Uint8Array): boolean {
  if (Bun.hash(reader) === Bun.hash(crate)) return true
  const [mine, theirs] = [reader, crate].map(commandsOf)
  if (!Bun.deepEquals(mine.commands, theirs.commands)) return false
  const extent = mine.coordinates.reduce((most, at) => Math.max(most, Math.abs(at)), 1)
  return mine.coordinates.every(
    (at, index) => Math.abs(at - theirs.coordinates[index]) <= extent * TOLERANCE
  )
}

/** The bytes a crate outline draws: its blob's, where its transform puts them. */
function drawn(
  { commandsBlob, transform }: v.InferOutput<typeof crateOutlinesSchema>[number],
  blobs: readonly Uint8Array[]
): Uint8Array {
  const saved = blobs[commandsBlob]
  if (!transform) return saved
  const [m00, m10, m01, m11, tx, ty] = transform
  return transformGeometryBlob(saved, m00, m01, m10, m11, tx, ty)
}

/** Whether the crate's outlines draw what the reader's do. */
export function sameOutlines(
  reader: readonly GeometryPath[],
  crate: unknown,
  blobs: readonly Uint8Array[]
): boolean {
  const outlines = v.parse(crateOutlinesSchema, crate)
  return (
    outlines.length === reader.length &&
    outlines.every(
      (outline, at) =>
        outline.windingRule === reader[at].windingRule &&
        sameOutline(reader[at].commandsBlob, drawn(outline, blobs))
    )
  )
}
