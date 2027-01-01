import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'
import { textStrokeSideDriver } from '#tests/helpers/canvas/text-stroke-sides/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = textStrokeSideDriver(() => editor.page)

test('saved text strokes keep to their side of the glyphs', async () => {
  await scenes.show()
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'saved-text-stroke-sides')
})

test('text laid out in its fonts is stroked along its letters', async () => {
  await scenes.showLaidOut()
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'laid-out-text-strokes', {
    region: { width: 520, height: 380 }
  })
})
