import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { motionDriver } from '#tests/helpers/canvas/motion/driver'
import type * as MotionScenes from '#tests/helpers/canvas/motion/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const motion = motionDriver(() => editor.page)
const scenes = pageScene<typeof MotionScenes>(
  () => editor.page,
  '/tests/helpers/canvas/motion/scene.ts'
)

test.afterEach(() => motion.close(undefined))

for (const [name, build] of [
  ['isolated-reveal', 'createIsolatedReveal'],
  ['shared-row', 'createSharedRow']
] as const) {
  test(`motion layout draws ${name} at its midpoint`, async () => {
    // These integer-aligned rectangles have no text or platform-specific chrome.
    test.info().snapshotSuffix = ''
    await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
    const frame = await scenes.build(build)
    await motion.seek(frame, 0.5)
    await editor.canvas.waitForRender()
    editor.canvas.assertNoErrors()
    expect(await editor.canvas.screenshotCanvasRegion(160, 96)).toMatchSnapshot(`${name}.png`)
  })
}
