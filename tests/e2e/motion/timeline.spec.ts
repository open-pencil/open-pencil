import type { Vector } from '@open-pencil/scene-graph/primitives'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { motionDriver, type AnimatedFrame } from '#tests/helpers/canvas/motion/driver'

const editor = useEditorSetup()
const motion = motionDriver(() => editor.page)
let animated: AnimatedFrame | undefined

const timeline = () => editor.page.getByTestId('motion-timeline')
const rows = () => timeline().getByRole('tree').getByRole('treeitem')
const playhead = () => editor.page.getByTestId('motion-timeline-playhead')

test.beforeEach(async () => {
  animated = await motion.addAnimatedFrame()
  await editor.page.getByTestId('properties-tab-motion').click()
  await expect(timeline()).toBeVisible()
  // Until the lanes are measured the whole timeline is a pixel wide, its keyframes on one another.
  const keyframes = rows().nth(3).locator('[data-slot=keyframe]')
  await expect
    .poll(async () => {
      const first = await keyframes.nth(0).boundingBox()
      const second = await keyframes.nth(1).boundingBox()
      return first !== null && second !== null && second.x >= first.x + first.width
    })
    .toBe(true)
})

test.afterEach(async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  await motion.close(animated)
})

test('Motion opens the timeline of the selected frame at its start', async () => {
  // The dot and its preset, then the card and its two keyed fields.
  await expect(rows()).toHaveCount(5)
  await expect(rows().nth(0)).toHaveAttribute('aria-level', '1')
  await expect(rows().nth(1)).toHaveAttribute('aria-level', '2')
  expect(await motion.playhead()).toBe(0)
})

test('the playhead steps a frame per arrow key and leaves the selection where it is', async () => {
  const card = animated?.card ?? ''
  await motion.select([card])
  const before = await motion.x(card)
  await playhead().focus()
  await editor.page.keyboard.press('Home')
  for (let step = 0; step < 6; step++) await editor.page.keyboard.press('ArrowRight')
  expect(await motion.playhead()).toBeCloseTo(0.1)
  expect(await motion.x(card)).toBe(before)
  await expect(editor.page.getByTestId('motion-timeline-timecode')).toContainText('00:00:100')
})

test('a layer folds and unfolds from the keyboard', async () => {
  await rows().first().focus()
  await editor.page.keyboard.press('ArrowLeft')
  await expect(rows()).toHaveCount(4)
  await editor.page.keyboard.press('ArrowRight')
  await expect(rows()).toHaveCount(5)
})

test('the stretch between two keyframes opens its easing in the Motion tab', async () => {
  // The card's Position X row: the dot and its preset come first, then the card.
  await rows().nth(3).locator('[data-slot=segment]').first().click()
  await expect(editor.page.getByTestId('motion-keyframe-easing')).toBeVisible()
})

test("a preset's bar opens its timing in the Motion tab and selects its layer", async () => {
  await rows().nth(1).locator('[data-slot=preset]').click()
  await expect(editor.page.getByTestId('motion-preset-delay')).toBeVisible()
  expect(await motion.selection()).toEqual([animated?.dot])
})

/** Drags `locator` by `dx` pixels along the timeline. */
async function dragBy(locator: ReturnType<typeof rows>, dx: number) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('nothing to drag')
  const y = box.y + box.height / 2
  await editor.page.mouse.move(box.x + box.width / 2, y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + box.width / 2 + dx, y, { steps: 6 })
  await editor.page.mouse.up()
}

test('a keyframe drags to a new time, as one undo step, and never past its neighbours', async () => {
  const card = animated?.card ?? ''
  // The card's Position X row, its keyframe at 0.6 s.
  const keyframe = rows().nth(3).locator('[data-slot=keyframe]').nth(1)
  await dragBy(keyframe, 60)
  const [, moved] = (await motion.keyframeTimes(card, 'motion/translationX')) ?? []
  expect(moved).toBeGreaterThan(0.6)
  expect(moved).toBeLessThan(1.4)
  await dragBy(keyframe, 2000)
  const [, , last] = (await motion.keyframeTimes(card, 'motion/translationX')) ?? []
  expect((await motion.keyframeTimes(card, 'motion/translationX'))?.[1]).toBeLessThan(last ?? 0)
  await motion.undo()
  expect((await motion.keyframeTimes(card, 'motion/translationX'))?.[1]).toBe(moved)
})

test("a preset's bar moves along the timeline", async () => {
  const dot = animated?.dot ?? ''
  const bar = rows().nth(1).locator('[data-slot=preset]')
  await dragBy(bar, 40)
  const [moved] = (await motion.presets(dot)) ?? []
  expect(moved.offset).toBeGreaterThan(0.4)
  expect(moved.duration).toBe(0.8)
})

test('a layer turned in 3D has its turn in the Motion tab, where changing it keys it', async () => {
  const card = animated?.card ?? ''
  await motion.select([card])
  const turn = editor.page.getByTestId('motion-panel').locator('[data-property=rotationY]')
  await expect(turn).toHaveCount(0)
  await editor.page.getByTestId('properties-tab-design').click()
  await editor.page.getByRole('button', { name: 'Add 3D effect' }).click()
  await editor.page.getByRole('menuitem', { name: '3D transform' }).click()
  await editor.page.getByTestId('properties-tab-motion').click()
  await turn.click()
  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('90')
  await editor.page.keyboard.press('Enter')
  expect(await motion.keyframeTimes(card, 'motion/rotationY')).toEqual([0])
  expect(await motion.keyframeValues(card, 'motion/rotationY')).toEqual([90])
  await expect(rows()).toHaveCount(6)
})

test('a field changed in the Motion tab keys it at the playhead', async () => {
  const card = animated?.card ?? ''
  await motion.select([card])
  await motion.seek(animated?.frame ?? '', 1)
  const panel = editor.page.getByTestId('motion-panel')
  const rotation = panel.locator('[data-property=rotation]')
  await rotation.click()
  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('45')
  await editor.page.keyboard.press('Enter')
  // From the card's keyframe before the playhead, its opacity at 0.8 s, to the playhead.
  expect(await motion.keyframeTimes(card, 'motion/rotation')).toEqual([0.8, 1])
  await expect(panel.locator('[data-key=on]')).toHaveCount(1)
})

/**
 * Keys the card's rotation at the playhead and presses on that keyframe in the timeline, where the
 * pointer stays down. Returns where it is and the times keyed.
 */
async function holdNewKeyframe() {
  const card = animated?.card ?? ''
  const rotation = () => motion.keyframeTimes(card, 'motion/rotation')
  await motion.select([card])
  await motion.seek(animated?.frame ?? '', 1)
  await editor.page.getByTestId('motion-panel').locator('[data-property=rotation]').click()
  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('45')
  await editor.page.keyboard.press('Enter')
  const keyed = await rotation()
  const key = editor.page.getByTestId('motion-panel').locator('[data-key=on]')
  await key.focus()
  // The card's Rotation row, under the dot's preset of the same name.
  const keyframe = rows().filter({ hasText: 'Rotation' }).last().locator('[data-slot=keyframe]')
  const box = await keyframe.nth(1).boundingBox()
  if (!box) throw new Error('no keyframe')
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await editor.page.mouse.move(at.x, at.y)
  await editor.page.mouse.down()
  return { at, keyed, key, rotation }
}

/** Drags on from `at` and lets go. */
async function dragOn(at: Vector) {
  await editor.page.mouse.move(at.x + 60, at.y, { steps: 3 })
  await editor.page.mouse.up()
}

test('a keyframe undone while it is pressed stays undone, and can be redone', async () => {
  const { at, keyed, rotation } = await holdNewKeyframe()
  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(rotation).toBeUndefined()
  await dragOn(at)
  expect(await rotation()).toBeUndefined()
  await editor.page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(rotation).toEqual(keyed)
})

test('a keyframe undone while it is dragged stays undone, and can be redone', async () => {
  const { at, keyed, rotation } = await holdNewKeyframe()
  await editor.page.mouse.move(at.x + 30, at.y, { steps: 3 })
  await expect.poll(rotation).not.toEqual(keyed)
  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(rotation).toBeUndefined()
  await dragOn(at)
  expect(await rotation()).toBeUndefined()
  await editor.page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(rotation).toEqual(keyed)
})

test('a keyframe taken off in the Motion tab while it is pressed stays off', async () => {
  const { at, keyed, key, rotation } = await holdNewKeyframe()
  await expect(key).toBeFocused()
  await editor.page.keyboard.press('Enter')
  await expect.poll(rotation).not.toEqual(keyed)
  const left = await rotation()
  await dragOn(at)
  expect(await rotation()).toEqual(left)
})

test('a layer dragged on the canvas keys its move at the playhead', async () => {
  const dot = animated?.dot ?? ''
  await motion.select([dot])
  await motion.seek(animated?.frame ?? '', 1)
  await editor.canvas.setView({ panX: 100, panY: 60, zoom: 1 })
  // The dot's centre: it turns there, so it is drawn where it rests.
  const from = await editor.canvas.screenPositionOf({ x: 330, y: 230 })
  await editor.page.mouse.move(from.x, from.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(from.x, from.y + 40, { steps: 8 })
  await editor.page.mouse.up()
  // From the dot's last keyframe before the playhead, its Rotation preset's start, to the playhead.
  expect(await motion.keyframeTimes(dot, 'motion/translationY')).toEqual([0.4, 1])
  expect(await motion.keyframeTimes(dot, 'motion/translationX')).toBeUndefined()
  expect(await motion.y(dot)).toBe(200)
})

test('a layer the timeline moved is clicked where it is drawn, not where it rests', async () => {
  const card = animated?.card ?? ''
  await motion.seek(animated?.frame ?? '', 1)
  await motion.select([])
  await editor.canvas.setView({ panX: 100, panY: 60, zoom: 1 })
  // At 1 s the card, resting at (40, 40) and 120 × 80, is drawn about 190 to the right.
  const drawn = await editor.canvas.screenPositionOf({ x: 290, y: 80 })
  await editor.page.mouse.click(drawn.x, drawn.y)
  expect(await motion.selection()).toEqual([card])
  const resting = await editor.canvas.screenPositionOf({ x: 60, y: 80 })
  await editor.page.mouse.click(resting.x, resting.y)
  expect(await motion.selection()).not.toContain(card)
})

/** Drags on the canvas from one scene point to another, in screen steps. */
async function dragOnCanvas(from: Vector, to: Vector) {
  const start = await editor.canvas.screenPositionOf(from)
  const end = await editor.canvas.screenPositionOf(to)
  await editor.page.mouse.move(start.x, start.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(end.x, end.y, { steps: 8 })
  await editor.page.mouse.up()
}

test('a layer resized from its drawn edge keys its size, and keeps its own', async () => {
  const card = animated?.card ?? ''
  await motion.seek(animated?.frame ?? '', 1)
  await motion.select([card])
  await editor.canvas.setView({ panX: 100, panY: 60, zoom: 1 })
  // At 1 s the card, 120 × 80 at (40, 40), is drawn 210 to the right: its right edge is at 370.
  await dragOnCanvas({ x: 370, y: 80 }, { x: 410, y: 80 })
  // From its keyframe before the playhead, its opacity at 0.8 s, to the playhead.
  expect(await motion.keyframeTimes(card, 'width')).toEqual([0.8, 1])
  expect(await motion.width(card)).toBe(120)
  await motion.undo()
  expect(await motion.keyframeTimes(card, 'width')).toBeUndefined()
  expect(await motion.width(card)).toBe(120)
})

test('a layer turned from its drawn corner keys its rotation, and keeps its own', async () => {
  const card = animated?.card ?? ''
  await motion.seek(animated?.frame ?? '', 1)
  await motion.select([card])
  await editor.canvas.setView({ panX: 100, panY: 60, zoom: 1 })
  // Just outside the drawn top-right corner, (370, 40), and round to below it.
  await dragOnCanvas({ x: 378, y: 32 }, { x: 390, y: 110 })
  expect((await motion.keyframeTimes(card, 'motion/rotation'))?.at(-1)).toBe(1)
  expect(await motion.rotation(card)).toBe(0)
})

test('a layer keyed wider resizes again from its drawn edge', async () => {
  const card = animated?.card ?? ''
  await motion.seek(animated?.frame ?? '', 1)
  await motion.select([card])
  await editor.canvas.setView({ panX: 100, panY: 60, zoom: 1 })
  await dragOnCanvas({ x: 370, y: 80 }, { x: 410, y: 80 })
  // Drawn 160 wide now: its right edge is at 410.
  await dragOnCanvas({ x: 410, y: 80 }, { x: 430, y: 80 })
  expect(await motion.keyframeTimes(card, 'width')).toEqual([0.8, 1])
  expect(await motion.keyframeValues(card, 'width')).toEqual([120, 180])
  expect(await motion.width(card)).toBe(120)
})

test('Escape puts back a keyframe being dragged', async () => {
  const card = animated?.card ?? ''
  const keyframe = rows().nth(3).locator('[data-slot=keyframe]').nth(1)
  const box = await keyframe.boundingBox()
  if (!box) throw new Error('no keyframe')
  const y = box.y + box.height / 2
  await editor.page.mouse.move(box.x + box.width / 2, y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + box.width / 2 + 60, y, { steps: 6 })
  // The drag is under way: the keyframe has followed the pointer before Escape.
  await expect
    .poll(async () => ((await keyframe.boundingBox())?.x ?? 0) - box.x)
    .toBeGreaterThan(50)
  await editor.page.keyboard.press('Escape')
  await editor.page.mouse.up()
  expect(await motion.keyframeTimes(card, 'motion/translationX')).toEqual([0, 0.6, 1.4])
})

test('a keyframe follows the pointer while it is dragged, before it is dropped', async () => {
  const keyframe = rows().nth(3).locator('[data-slot=keyframe]').nth(1)
  const box = await keyframe.boundingBox()
  if (!box) throw new Error('no keyframe')
  const y = box.y + box.height / 2
  await editor.page.mouse.move(box.x + box.width / 2, y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(box.x + box.width / 2 + 60, y, { steps: 6 })
  const moved = await keyframe.boundingBox()
  await editor.page.mouse.up()
  expect((moved?.x ?? 0) - box.x).toBeGreaterThan(50)
})

test('the Motion tab reads values mid-animation rounded, as the Design panel does', async () => {
  const card = animated?.card ?? ''
  await motion.select([card])
  // At 0.1 s the card is an eighth of the way to opaque and a sixth of the way through its move.
  await motion.seek(animated?.frame ?? '', 0.1)
  const panel = editor.page.getByTestId('motion-panel')
  await expect(panel.locator('[data-property=opacity]')).toContainText('13')
  await expect(panel.locator('[data-property=opacity]')).not.toContainText('12.5')
  await expect(panel.locator('[data-property=x]')).toContainText('66.67')
  // The card's Opacity row reads the same: rows run dot, its preset, card, Position X, Opacity.
  await expect(rows().nth(4)).toContainText('13%')
})

test('a pinch zooms the lanes about the pointer, and a sideways swipe scrolls through time', async () => {
  const keyframes = rows().nth(3).locator('[data-slot=keyframe]')
  const at = async (index: number) => (await keyframes.nth(index).boundingBox())?.x ?? 0
  const before = { first: await at(0), second: await at(1) }
  const box = await keyframes.nth(1).boundingBox()
  if (!box) throw new Error('no keyframe')
  // A trackpad pinch reaches the page as Ctrl with the wheel; the keyframe under the pointer stays.
  await editor.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await editor.page.keyboard.down('Control')
  await editor.page.mouse.wheel(0, -50)
  await editor.page.keyboard.up('Control')
  const zoomed = { first: await at(0), second: await at(1) }
  expect(zoomed.second - zoomed.first).toBeGreaterThan((before.second - before.first) * 1.2)
  expect(Math.abs(zoomed.second - before.second)).toBeLessThan(2)
  await editor.page.mouse.wheel(60, 0)
  expect(await at(1)).toBeLessThan(zoomed.second - 50)
})

test('a row of the timeline selects its layer when clicked', async () => {
  const dot = animated?.dot ?? ''
  await motion.select([])
  // The Dot's own row, the first: its name selects it, as the layers list's would.
  await rows().nth(0).getByText('Dot').click()
  expect(await motion.selection()).toEqual([dot])
})

test("a preset's delay is set from the Motion tab", async () => {
  const dot = animated?.dot ?? ''
  await rows().nth(1).locator('[data-slot=preset]').click()
  const delay = editor.page.getByTestId('motion-preset-delay')
  await delay.click()
  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('600')
  await editor.page.keyboard.press('Enter')
  expect((await motion.presets(dot))?.[0]?.offset).toBe(0.6)
})

test('the playhead follows the frame the timeline shows', async () => {
  // Built at rest: a scene drawn at a playhead never settles into tiles, which building waits for.
  await editor.page.getByTestId('properties-tab-design').click()
  const second = await motion.addSecondFrame()
  await motion.select([animated?.frame ?? ''])
  await editor.page.getByTestId('properties-tab-motion').click()
  await expect.poll(() => motion.playheadFrame()).toBe(animated?.frame)
  await motion.select([second])
  await expect.poll(() => motion.playheadFrame()).toBe(second)
  expect(await motion.playhead()).toBe(0)
})

test('a timeline of many layers mounts the rows in view, reached by scrolling and keys', async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  const crowd = await motion.addCrowdedFrame(100)
  await motion.select([crowd])
  await editor.page.getByTestId('properties-tab-motion').click()
  // Topmost first, so the last dot drawn is the first row.
  const first = rows().filter({ hasText: 'Dot 99' })
  const last = rows().filter({ hasText: /^Dot 0$/ })
  await expect(first).toBeVisible()
  await expect(last).toHaveCount(0)

  // A keyframe's drag goes on once its row is scrolled out of view.
  const keyframe = await rows().nth(1).locator('[data-slot=keyframe]').nth(1).boundingBox()
  if (!keyframe) throw new Error('no keyframe')
  const from = { x: keyframe.x + keyframe.width / 2, y: keyframe.y + keyframe.height / 2 }
  await editor.page.mouse.move(from.x, from.y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(from.x - 40, from.y, { steps: 4 })
  await editor.page.mouse.wheel(0, 100_000)
  await expect(last).toBeVisible()
  await expect(first).toHaveCount(0)
  const dot = await motion.childNamed(crowd, 'Dot 99')
  const unmounted = (await motion.keyframeTimes(dot, 'opacity'))?.[1] ?? 0
  expect(unmounted).toBeLessThan(1)
  await editor.page.mouse.move(from.x - 80, from.y, { steps: 4 })
  await editor.page.mouse.up()
  const released = (await motion.keyframeTimes(dot, 'opacity'))?.[1] ?? 0
  expect(released).toBeGreaterThan(0)
  expect(released).toBeLessThan(unmounted)

  await last.focus()
  await editor.page.keyboard.press('Home')
  await expect(first).toBeFocused()
})

test('leaving Motion leaves the timeline: layers draw and edit as they rest', async () => {
  await editor.page.getByTestId('properties-tab-design').click()
  await expect.poll(() => motion.playhead()).toBeNull()
})
