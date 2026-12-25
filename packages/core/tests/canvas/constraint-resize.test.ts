import { expect, test } from 'bun:test'
import { resolve } from 'node:path'

import { testRenderer } from '#core-tests/canvas/helpers'
import { decodePNG } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { materializeDocument } from '@open-pencil/fig'
import { expectDefined } from '@open-pencil/test-support/assert'
import { absoluteConstraintRecords } from '@open-pencil/test-support/fig/absolute-constraints'
import { FIXTURES } from '@open-pencil/test-support/paths'
test('absolute resize constraints match native Figma pixels', async () => {
  const { graph, sources } = materializeDocument(absoluteConstraintRecords())
  const ck = await getCanvasKit()
  const renderer = testRenderer(ck)
  const root = expectDefined(sources.get('1:4'))
  const decode = (bytes: Uint8Array) => {
    const image = decodePNG(ck, bytes)
    expect([image.width, image.height]).toEqual([200, 120])
    return image.data
  }

  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, graph.getPages()[0].id, [root], {
      scale: 1,
      format: 'PNG',
      trimTransparent: false
    })
  )
  const native = new Uint8Array(
    await Bun.file(resolve(FIXTURES, 'absolute-constraint-figma.png')).arrayBuffer()
  )
  expect(decode(png)).toEqual(decode(native))
})
