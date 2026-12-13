import { describe, expect, test } from 'bun:test'

import { SLIDE_ANIMATION } from '#core-tests/helpers/lottie'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { imageMimeType } from '@open-pencil/scene-graph/images'
import { lottieOfPaint } from '@open-pencil/scene-graph/lottie'
import { expectDefined } from '@open-pencil/test-support/assert'

import { withHeadlessExport } from '#core/io/formats/raster'

describe('Lottie fills in .fig files', () => {
  test('a layer keeps its animation and first frame through saving and reopening', async () => {
    const editor = createEditor()
    await withHeadlessExport(async (renderer, ck) => {
      editor.setCanvasKit(ck, renderer)
      await editor.placeFiles([new File([JSON.stringify(SLIDE_ANIMATION)], 'slide.json')], 200, 100)
    })
    const [placed] = editor.graph.getChildren(editor.state.currentPageId)
    const before = expectDefined(lottieOfPaint(placed, placed.fills[0]))
    // The first frame is a PNG, which Figma shows in the animation's place.
    expect(imageMimeType(expectDefined(editor.graph.images.get(before.image)))).toBe('image/png')

    const bytes = await exportFigFile(editor.graph)
    const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
    const [layer] = graph.getChildren(graph.getPages()[0].id)
    const after = expectDefined(lottieOfPaint(layer, layer.fills[0]))
    expect(after).toMatchObject({ name: 'slide.json', width: 100, height: 50, frameRate: 60 })
    expect(graph.images.get(after.source)).toEqual(editor.graph.images.get(before.source))
    expect(graph.images.has(after.image)).toBe(true)
  })
})
