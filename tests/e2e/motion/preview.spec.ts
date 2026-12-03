import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { motionDriver, type AnimatedFrame } from '#tests/helpers/canvas/motion/driver'

const editor = useEditorSetup()
const motion = motionDriver(() => editor.page)
let animated: AnimatedFrame | undefined

const pill = () => editor.page.locator('[data-mode="preview"]')

test.afterEach(async () => {
  await editor.page.keyboard.press('ControlOrMeta+Alt+Enter')
  await expect(pill()).toBeHidden()
  await motion.close(animated)
})

test("preview plays the page's timelines, pauses them, and Reset plays them from the start", async () => {
  animated = await motion.addAnimatedFrame()
  const { frame } = animated
  await editor.page.keyboard.press('ControlOrMeta+Alt+Enter')
  const toggle = pill().locator('[data-property="preview-motion"]')
  await expect(toggle).toHaveAccessibleName('Pause motion')
  // The frame's timeline runs on from when preview opened.
  await expect.poll(() => motion.previewTime(frame)).toBeGreaterThan(0.2)

  await toggle.click()
  await expect(toggle).toHaveAccessibleName('Play motion')
  expect(await motion.previewMotion()).toBe('paused')
  const held = await motion.previewTime(frame)
  await editor.page.waitForTimeout(300)
  expect(await motion.previewTime(frame)).toBe(held)

  // Reset puts it back at its start, playing.
  await pill().locator('[data-property="preview-reset"]').click()
  await expect(toggle).toHaveAccessibleName('Pause motion')
  expect(await motion.previewTime(frame)).toBeLessThan(held ?? 0)
  await expect.poll(() => motion.previewTime(frame)).toBeGreaterThan(0.1)
})
