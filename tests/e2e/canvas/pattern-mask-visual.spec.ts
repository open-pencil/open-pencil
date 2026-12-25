import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { maskSceneDriver } from '#tests/helpers/canvas/masks/driver'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = maskSceneDriver(() => editor.page)

test('pattern fills from source nodes', async () => {
  await scenes.show('pattern-fills')
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'pattern-fills-from-source-nodes')
})

test('pattern strokes from source nodes', async () => {
  await scenes.show('pattern-strokes')
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'pattern-strokes-from-source-nodes')
})

test('luminance masks and transformed tile fills', async () => {
  await scenes.show('luminance-masks')
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'luminance-masks-and-transformed-tile-fills')
})

test('a mask applies its opacity and blur to what it masks', async () => {
  await scenes.show('mask-effects')
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'mask-opacity-and-blur')
})
