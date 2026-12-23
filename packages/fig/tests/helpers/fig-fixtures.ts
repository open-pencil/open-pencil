import { writeFigArchive } from '#fig/archive/index'
import { deflateSync } from 'fflate'

import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'

/** A `.fig` archive of `records` and the blobs they name, as a file read from disk gives it. */
export async function figArchiveOf(
  records: NodeChange[],
  blobs: readonly Uint8Array[] = []
): Promise<ArrayBuffer> {
  await initCodec()
  const archive = writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage({
      ...createNodeChangesMessage(0, 0, records),
      blobs: blobs.map((bytes) => ({ bytes }))
    }),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}'
  })
  return new Uint8Array(archive).buffer
}
