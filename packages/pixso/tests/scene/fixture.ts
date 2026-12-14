import { buildPixsoScene, type PixsoSceneOptions } from '#pixso/scene.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

const version = { app_version: 'v3.0.6.10', kiwi_version: 'v10.01' }
export const guid = (localID: number) => ({ sessionID: 0, localID })
export const layer = (
  id: number,
  type: string,
  parent: number,
  extra: RuntimeMessage = {},
  position = '!'
): RuntimeMessage => ({
  type,
  guid: guid(id),
  parentIndex: { guid: guid(parent), position },
  ...extra
})

export const canvas = layer(1, 'CANVAS', 0, { name: 'Основная' })
export const solid = { type: 'SOLID', color: { r: 255, g: 0, b: 128, a: 255 }, opacity: 0.5 }
export const size = { x: 40, y: 30 }

export function graphOf(
  pixsoNodes: RuntimeMessage[],
  blobs: RuntimeMessage[] = [],
  options?: PixsoSceneOptions
) {
  return buildPixsoScene(
    {
      version,
      documentMember: 'native.pix',
      schemaBytes: new Uint8Array(),
      message: { pixsoNodes, blobs },
      members: new Map()
    },
    options
  )
}
