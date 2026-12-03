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
  const reset = pill().locator('[data-property="preview-reset"]')
  await expect(toggle).toHaveAccessibleName('Pause motion')
  const drawn = () => editor.canvas.screenshotCanvasRegion()

  // The frame's timeline runs on from when preview opened, and the canvas draws it moving.
  await expect.poll(() => motion.previewTime(frame)).toBeGreaterThan(0.2)
  const playing = await drawn()
  await editor.page.waitForTimeout(250)
  expect((await drawn()).equals(playing)).toBe(false)

  // Paused, the timeline and the canvas hold still.
  await toggle.click()
  await expect(toggle).toHaveAccessibleName('Play motion')
  expect(await motion.previewMotion()).toBe('paused')
  const held = await motion.previewTime(frame)
  const paused = await drawn()
  await editor.page.waitForTimeout(300)
  expect(await motion.previewTime(frame)).toBe(held)
  expect((await drawn()).equals(paused)).toBe(true)

  // Reset puts it back near its start, playing: the canvas draws another moment.
  await reset.click()
  await expect(toggle).toHaveAccessibleName('Pause motion')
  await toggle.click()
  expect(await motion.previewTime(frame)).toBeLessThan(held ?? 0)
  await expect.poll(async () => (await drawn()).equals(paused)).toBe(false)
  await toggle.click()
  await expect.poll(() => motion.previewTime(frame)).toBeGreaterThan(0.1)
})
