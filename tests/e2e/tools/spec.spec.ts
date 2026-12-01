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

test("a spec's instance is drilled into and edited as any instance, its Markdown following", async () => {
  const pill = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const component = store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: 'Pill',
      x: 900,
      y: 0,
      width: 120,
      height: 40,
      fills: [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
    store.graph.createNode('TEXT', component.id, {
      name: 'Label',
      x: 20,
      y: 10,
      width: 80,
      height: 20,
      text: 'Pay',
      fontSize: 16
    })
    return component.id
  })
  await spec.add('# Checkout\n\n::instance{component="Pill"}\n::\n', 0, 0)
  const placed = await lastSpec()
  const instanceId = placed.blocks[1].id
  const label = await editor.page.evaluate(
    ({ instanceId }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const text = store.graph.getChildren(instanceId)[0]
      const at = store.graph.getAbsolutePosition(text.id)
      return { id: text.id, x: at.x + 10, y: at.y + text.height / 2 }
    },
    { instanceId }
  )
  expect(pill).toBeTruthy()
  // A click selects the spec; each double-click goes one level in, as into any instance.
  const point = spec.point(label.x, label.y)
  await editor.canvas.click(point.x, point.y)
  await editor.canvas.waitForRender()
  expect((await spec.focus()).selected).toEqual([placed.id])
  await doubleClick(label.x, label.y)
  expect((await spec.focus()).selected).toEqual([instanceId])
  await doubleClick(label.x, label.y)
  expect((await spec.focus()).selected).toEqual([label.id])
  await doubleClick(label.x, label.y)
  expect((await spec.focus()).editing).toBe(label.id)

  await editor.page.keyboard.press('ControlOrMeta+a')
  await editor.page.keyboard.type('Pay now')
  await editor.page.keyboard.press('Escape')
  await editor.canvas.waitForRender()
  await expect.poll(async () => (await lastSpec()).markdown).toContain('Label:text: Pay now')
})

test('Enter, shorthand, Backspace, and arrows edit a spec block by block', async () => {
  await spec.add('# Title\n\nFirst.\n', 0, 0)
  const placed = await lastSpec()
  const [title, first] = placed.blocks

  // Into the paragraph, at its end.
  const start = await spec.blockPoint(placed.id, 1)
  const point = spec.point(start.x, start.y)
  await editor.canvas.click(point.x, point.y)
  await doubleClick(start.x, start.y)
  expect((await spec.focus()).editing).toBe(first.id)
  await editor.page.keyboard.press('End')

  // Enter starts a paragraph, `## ` turns it into a heading, Enter again leaves it.
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type('## Next')
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type('Body')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\nFirst.\n\n## Next\n\nBody\n')
  const typed = await lastSpec()
  expect(typed.blocks.map((block) => block.kind)).toEqual([
    'heading',
    'paragraph',
    'heading',
    'paragraph'
  ])
  expect(typed.blocks.slice(0, 2).map((block) => block.id)).toEqual([title.id, first.id])

  // Up from the first line goes on in the block before; Backspace at a start joins them.
  await editor.page.keyboard.press('ArrowUp')
  expect((await spec.focus()).editing).toBe(typed.blocks[2].id)
  await editor.page.keyboard.press('ArrowDown')
  await editor.page.keyboard.press('Home')
  await editor.page.keyboard.press('Backspace')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\nFirst.\n\n## NextBody\n')
  expect((await spec.focus()).editing).toBe(typed.blocks[2].id)

  // Each change of blocks is one undo step.
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\nFirst.\n\n## Next\n\nBody\n')
})

test('inline Markdown typed into a block takes its style, and typing goes on plain', async () => {
  await spec.add('# Title\n\nStart.\n', 0, 0)
  const placed = await lastSpec()
  const start = await spec.blockPoint(placed.id, 1)
  const point = spec.point(start.x, start.y)
  await editor.canvas.click(point.x, point.y)
  await doubleClick(start.x, start.y)
  await editor.page.keyboard.press('End')
  await editor.page.keyboard.type(' **bold** then `code` and snake_case_name')
  await editor.page.keyboard.press('Escape')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\nStart. **bold** then `code` and snake_case_name\n')
})

test('Enter over a selection replaces it and starts a block', async () => {
  await editor.page.keyboard.press('d')
  const at = spec.point(40, 60)
  await editor.canvas.click(at.x, at.y)
  await editor.canvas.waitForRender()
  // The new spec's title is selected, ready to type over.
  await editor.page.keyboard.press('Enter')
  await editor.page.keyboard.type('Body')
  await editor.page.keyboard.press('Escape')
  const placed = await lastSpec()
  expect(placed.blocks.map((block) => [block.kind, block.text])).toEqual([
    ['heading', ''],
    ['paragraph', 'Body']
  ])
})

test('the Design panel formats the block being typed into with Markdown’s marks and types', async () => {
  await spec.add('# Title\n\nPay the total now\n', 0, 0)
  const placed = await lastSpec()
  const start = await spec.blockPoint(placed.id, 1)
  const point = spec.point(start.x, start.y)
  await editor.canvas.click(point.x, point.y)
  await doubleClick(start.x, start.y)
  await editor.page.keyboard.press('End')
  await editor.page.keyboard.press('Alt+ArrowLeft')
  await editor.page.keyboard.press('Alt+Shift+ArrowLeft')

  const formatting = editor.page.getByTestId('spec-formatting')
  await formatting.locator('[data-mark="bold"]').click()
  await expect(formatting.locator('[data-mark="bold"]')).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\nPay the **total** now\n')

  await editor.page.getByTestId('spec-block-type').click()
  await editor.page.getByRole('option', { name: 'Heading 2' }).click()
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Title\n\n## Pay the **total** now\n')
})
