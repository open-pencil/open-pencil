import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { specDriver } from '#tests/helpers/canvas/spec-driver'

const editor = useEditorSetupWithClear()
const spec = specDriver(() => editor.page)

test.beforeEach(async () => {
  await editor.page.keyboard.press('Escape')
  await spec.showOrigin()
})

async function lastSpec() {
  const placed = (await spec.specs()).at(-1)
  if (!placed) throw new Error('Missing spec')
  return placed
}

/** Double-clicks the middle of a spec block's first line, at a page point. */
async function doubleClick(x: number, y: number) {
  const point = spec.point(x, y)
  await editor.canvas.dblclick(point.x, point.y)
  await editor.canvas.waitForRender()
}

test('D places a spec with its corner at the click, typing into its title', async () => {
  await editor.page.keyboard.press('d')
  expect((await spec.focus()).tool).toBe('SPEC')
  const point = spec.point(40, 60)
  await editor.canvas.click(point.x, point.y)
  await editor.canvas.waitForRender()

  const placed = await lastSpec()
  expect(placed).toMatchObject({ x: 40, y: 60, blocks: [{ kind: 'heading' }] })
  const focus = await spec.focus()
  expect(focus).toMatchObject({ tool: 'SELECT', selected: [placed.id] })
  expect(focus.editing).toBe(placed.blocks[0].id)

  await editor.page.keyboard.type('Checkout')
  await editor.page.keyboard.press('Escape')
  await editor.canvas.waitForRender()
  await expect.poll(async () => (await lastSpec()).markdown).toBe('# Checkout\n')
})

test('a block is typed into where it is double-clicked, and only its Markdown changes', async () => {
  await spec.add('# Title\n\n* star bullet\n\nPay now.\n', 0, 0)
  const before = await lastSpec()
  const paragraph = before.blocks[2]

  // A click selects the spec as a whole; the paragraph sits under the title and the list.
  const point = spec.point(60, 158)
  await editor.canvas.click(point.x, point.y)
  await editor.canvas.waitForRender()
  expect(await spec.focus()).toMatchObject({ selected: [before.id], editing: null })
  await doubleClick(60, 158)
  expect((await spec.focus()).editing).toBe(paragraph.id)
  await editor.page.keyboard.press('End')
  await editor.page.keyboard.type(' Or later.')
  await editor.page.keyboard.press('Escape')
  await editor.canvas.waitForRender()

  // A click on another block while typing moves into it.
  await doubleClick(60, 158)
  const heading = spec.point(60, 70)
  await editor.canvas.click(heading.x, heading.y)
  await editor.canvas.waitForRender()
  expect(await spec.focus()).toMatchObject({ selected: [before.id], editing: before.blocks[0].id })
  await editor.page.keyboard.press('Escape')

  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\n* star bullet\n\nPay now. Or later.\n')
  const after = await lastSpec()
  expect(after.blocks.map((block) => block.id)).toEqual(before.blocks.map((block) => block.id))

  await editor.page.keyboard.press('ControlOrMeta+z')
  await editor.canvas.waitForRender()
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\n* star bullet\n\nPay now.\n')
})
