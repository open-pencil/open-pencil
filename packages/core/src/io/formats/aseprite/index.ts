import { filename } from 'pathe/utils'

import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  aseFromSpriteGraph,
  readAseFile,
  spriteGraphFromAse,
  writeAseFile
} from '@open-pencil/sprite'

import type { ReadDocumentInput } from '#core/io/types'

/** A pixel document holding the sprite an `.aseprite` or `.ase` file holds, named after the file. */
export function readAsepriteDocument(input: ReadDocumentInput): SceneGraph {
  const name = input.name ? filename(input.name) : undefined
  return spriteGraphFromAse(readAseFile(input.data), { name })
}

/** The `.aseprite` file a pixel document's one sprite saves as. */
export function writeAsepriteDocument(graph: SceneGraph): Uint8Array<ArrayBuffer> {
  return writeAseFile(aseFromSpriteGraph(graph))
}
