import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { motionDriver } from '#tests/helpers/canvas/motion/driver'
import type * as MotionScenes from '#tests/helpers/canvas/motion/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

for (const [name, build] of [
  ['isolated-reveal', 'createIsolatedReveal'],
  ['shared-row', 'createSharedRow']
] as const) {
  test(`motion layout draws ${name} at its midpoint`, async ({ page }) => {
    await page.goto('/?test&no-chrome&no-rulers')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await canvas.clearCanvas()
    const motion = motionDriver(() => page)
    const scenes = pageScene<typeof MotionScenes>(
      () => page,
      '/tests/helpers/canvas/motion/scene.ts'
    )

    // These integer-aligned rectangles have no text or platform-specific chrome.
    test.info().snapshotSuffix = ''
    await showView(page, { zoom: 1, panX: 0, panY: 0 })
    const frame = await scenes.build(build)
    await motion.seek(frame, 0.5)
    await canvas.waitForRender()
    canvas.assertNoErrors()
    expect(await canvas.screenshotCanvasRegion(160, 96)).toMatchSnapshot(`${name}.png`)
  })
}
