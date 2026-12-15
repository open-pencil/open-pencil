import { expect, test, useEditorSetup, withHeldClock } from '#tests/e2e/fixtures'
import { motionDriver, type AnimatedFrame } from '#tests/helpers/canvas/motion/driver'
import { settleSceneOnHeldClock } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetup('/?test', { clock: true })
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
  // The canvas alone: the pill's buttons fade their hover on the real clock, not the page's.
  const drawn = () => editor.canvas.screenshotCanvasRegion(undefined, undefined, [pill()])
  const clock = editor.page.clock

  // The frame's timeline runs on from when preview opened.
  await expect.poll(() => motion.previewTime(frame)).toBeGreaterThan(0.2)

  await withHeldClock(editor.page, async () => {
    // From its start, the canvas draws it moving.
    await reset.click()
    await clock.runFor(300)
    expect(await motion.previewTime(frame)).toBeGreaterThan(0.2)
    const playing = await drawn()
    await clock.runFor(100)
    expect((await drawn()).equals(playing)).toBe(false)

    // Paused, the timeline and the canvas hold still.
    await toggle.click()
    await expect(toggle).toHaveAccessibleName('Play motion')
    expect(await motion.previewMotion()).toBe('paused')
    await settleSceneOnHeldClock(editor.page)
    const held = await motion.previewTime(frame)
    const paused = await drawn()
    await clock.runFor(300)
    await settleSceneOnHeldClock(editor.page)
    expect(await motion.previewTime(frame)).toBe(held)
    expect((await drawn()).equals(paused)).toBe(true)

    // Reset puts it back at its start, playing: the canvas draws another moment.
    await reset.click()
    await expect(toggle).toHaveAccessibleName('Pause motion')
    await clock.runFor(50)
    expect(await motion.previewTime(frame)).toBeLessThan(held ?? 0)
    expect((await drawn()).equals(paused)).toBe(false)
    await clock.runFor(100)
    expect(await motion.previewTime(frame)).toBeGreaterThan(0.1)
  })
})
