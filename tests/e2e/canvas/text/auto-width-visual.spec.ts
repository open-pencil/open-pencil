import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'
import { textAutoWidthDriver } from '#tests/helpers/canvas/text-auto-width/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const autoWidth = textAutoWidthDriver(() => editor.page)

test('truncates text that sizes its own width at its max width', async () => {
  await autoWidth.show()
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'text-auto-width', { region: { width: 320, height: 260 } })
})
