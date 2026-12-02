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

test('a token shows its variable live, and the Spec section opens the variable', async () => {
  const primary = await spec.addColorVariable('Colors', 'color/primary', { r: 0.2, g: 0.4, b: 1 })
  await spec.add('# Brand\n\nPrimary is :token{name="color/primary"}.\n', 0, 0)
  await expect.poll(async () => (await lastSpec()).blocks[1]?.text).toBe('Primary is ● #3366FF.')

  await spec.setColorVariable(primary, { r: 1, g: 0, b: 0 })
  await expect.poll(async () => (await lastSpec()).blocks[1]?.text).toBe('Primary is ● #FF0000.')
  expect((await lastSpec()).markdown).toBe('# Brand\n\nPrimary is :token{name="color/primary"}.\n')
  // The value is derived: undo has nothing of its own to take back.
  await editor.page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await lastSpec()).blocks[1]?.text).toBe('Primary is ● #3366FF.')

  await editor.page.evaluate(
    (id) => window.openPencil?.getStore?.().select([id]),
    (await lastSpec()).id
  )
  const row = editor.page.locator('[data-property="spec-token"]')
  await expect(row).toContainText('color/primary')
  await row.locator('[data-property="spec-open-variable"]').click()
  const dialog = editor.page.getByTestId('variables-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('option', { selected: true })).toContainText('--color-primary')
})

test('/ inserts a token or a table of a collection, and a table follows its variables', async () => {
  const primary = await spec.addColorVariable('Palette', 'color/accent', { r: 0.2, g: 0.4, b: 1 })
  await spec.add('# Brand\n\nUse\n', 0, 0)
  const placed = await lastSpec()
  const start = await spec.blockPoint(placed.id, 1)
  const point = spec.point(start.x, start.y)
  await editor.canvas.click(point.x, point.y)
  await editor.canvas.dblclick(point.x, point.y)
  await editor.canvas.waitForRender()
  const keyboard = editor.page.keyboard
  await keyboard.press('End')
  // A `/` opens the menu at the start of a word.
  await keyboard.type(' /accent')
  const menu = editor.page.getByTestId('spec-insert-menu')
  await expect(menu.getByRole('option', { name: 'color/accent' })).toHaveAttribute(
    'data-highlighted'
  )
  await keyboard.press('Enter')
  await keyboard.type(' now')
  await keyboard.press('Enter')
  await keyboard.type('/palette')
  await menu.getByRole('option', { name: 'Palette' }).click()
  await keyboard.press('Escape')
  await expect
    .poll(async () => (await lastSpec()).markdown)
    .toBe('# Brand\n\nUse :token{name="color/accent"} now\n\n::tokens{collection="Palette"}\n::\n')
  const table = () =>
    editor.page.evaluate((id) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const frame = store.graph.getChildren(id).find((layer) => layer.type === 'FRAME')
      if (!frame) return []
      return store.graph
        .getChildren(frame.id)
        .map((row) =>
          store.graph
            .getChildren(row.id)
            .map(
              (cell) =>
                store.graph.getChildren(cell.id).find((layer) => layer.type === 'TEXT')?.text
            )
        )
    }, placed.id)
  await expect.poll(table).toEqual([
    ['Palette', 'Mode 1'],
    ['color/accent', '#3366FF']
  ])
  await spec.setColorVariable(primary, { r: 0, g: 0, b: 0 })
  await expect.poll(async () => (await table())[1]?.[1]).toBe('#000000')
})
