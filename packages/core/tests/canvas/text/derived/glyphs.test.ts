import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { rectBlob, rect } from '@open-pencil/test-support/geometry'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { drawDerivedText } from '#core/canvas/text/derived'
import { getCanvasKit } from '#core/canvaskit'

test('decodes each saved glyph once, however often its text is recorded', async () => {
  const ck = await getCanvasKit()
  const graph = new SceneGraph()
  const text = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'AB',
    width: 40,
    height: 20,
    fontSize: 10,
    derivedTextGlyphs: [
      { commandsBlob: rectBlob(rect(0, 0, 1, 1)), x: 0, y: 10, fontSize: 10, firstCharacter: 0 },
      { commandsBlob: rectBlob(rect(0, 0, 1, 1)), x: 20, y: 10, fontSize: 10, firstCharacter: 1 }
    ]
  })
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
  const recorder = new ck.PictureRecorder()
  try {
    const record = () => {
      drawDerivedText(renderer, recorder.beginRecording(ck.LTRBRect(0, 0, 40, 20)), text)
      recorder.finishRecordingAsPicture().delete()
    }
    record()
    const decoded = [...renderer.textCaches.derivedGlyphPaths.values()]
    expect(decoded).toHaveLength(2)
    record()
    // Recording the text again draws the outlines decoded the first time.
    expect([...renderer.textCaches.derivedGlyphPaths.values()]).toEqual(decoded)
  } finally {
    recorder.delete()
    renderer.destroy()
  }
})
