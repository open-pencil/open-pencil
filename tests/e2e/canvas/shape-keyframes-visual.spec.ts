import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { motionDriver } from '#tests/helpers/canvas/motion/driver'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetup('/?test&no-chrome')
const motion = motionDriver(() => editor.page)
let frame: string | undefined

test.afterEach(() => motion.close(frame ? { frame, card: '', dot: '' } : undefined))

test('a path its timeline changes draws between its shapes, then as it rests', async () => {
  frame = await motion.addMorphingFrame()
  const drawn = async () => {
    await waitForSettledScene(editor.page)
    editor.canvas.assertNoErrors()
    return editor.canvas.screenshotCanvasRegion(400, 300)
  }
  // One renderer draws every moment, so a path it cached must follow each.
  await motion.seek(frame, 0.5)
  expect(await drawn()).toMatchSnapshot('shape-morph-halfway.png')
  await motion.seek(frame, 1)
  expect(await drawn()).toMatchSnapshot('shape-morph-end.png')
  await motion.clearPlayhead()
  expect(await drawn()).toMatchSnapshot('shape-morph-rest.png')
})
