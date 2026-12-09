import { extname } from 'pathe'

import type { IOFormatAdapter } from '#core/io/types'

/** Aseprite's sprites, `.aseprite` and the older `.ase`, which LibreSprite still writes. */
export const ASEPRITE_EXTENSIONS: readonly string[] = ['aseprite', 'ase']

function isSpriteFile(fileName: string): boolean {
  return ASEPRITE_EXTENSIONS.includes(extname(fileName).slice(1).toLowerCase())
}

/** A pixel document's own file, loaded on first use: most sessions never open one. */
export const asepriteFormat: IOFormatAdapter<'aseprite'> = {
  id: 'aseprite',
  label: 'Aseprite Sprite',
  role: 'native-document',
  category: 'document',
  extensions: [...ASEPRITE_EXTENSIONS],
  mimeTypes: [],
  support: {
    readDocument: true,
    writeDocument: true
  },
  matchesFile: isSpriteFile,
  async readDocument(input) {
    const { readAsepriteDocument } = await import('./index')
    return { graph: readAsepriteDocument(input), sourceFormat: 'aseprite' }
  },
  async writeDocument(graph) {
    const { writeAsepriteDocument } = await import('./index')
    const data = writeAsepriteDocument(graph)
    return { format: 'aseprite', mimeType: 'application/octet-stream', extension: 'aseprite', data }
  }
}
