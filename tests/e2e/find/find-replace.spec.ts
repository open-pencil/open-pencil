import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { findDriver } from '#tests/helpers/find/driver'

const editor = useEditorSetupWithClear('/?test&no-rulers')
const search = findDriver(() => editor.page)

test.afterEach(async () => {
  editor.canvas.assertNoErrors()
  await search.reset()
})

test('lists a row per match and walks them from the field or the list', async () => {
  const { textIds } = await search.seed(['Pencil and pencil', 'a PENCIL', 'unrelated'])
  const [first, second] = textIds
  await search.find('pencil')
  await expect(search.results()).toHaveCount(3)
  await expect.poll(search.selectedIds).toEqual([first])

  await editor.page.keyboard.press('Shift+Enter')
  await expect.poll(search.selectedIds).toEqual([second])
  await editor.page.keyboard.press('ControlOrMeta+Shift+f')
  await expect.poll(search.selectedIds).toEqual([first])
  await editor.page.keyboard.press('ControlOrMeta+Shift+d')
  await expect.poll(search.selectedIds).toEqual([second])
  await search.results().first().click()
  await expect.poll(search.selectedIds).toEqual([first])

  await search.field().fill('nowhere')
  await expect(search.panel().getByRole('status')).toHaveText('No matches')
  await expect(search.results()).toHaveCount(0)

  await search.field().press('Escape')
  await expect(search.panel()).toBeHidden()
})

test('opens the list on the current match when the panels come back', async () => {
  await search.seed(Array.from({ length: 60 }, () => 'pencil'))
  await search.find('pencil')
  await expect(search.panel().getByRole('status')).toHaveText('1 of 60')
  await editor.page.keyboard.press('Shift+Enter')
  const current = search.panel().locator('[aria-current="true"]')
  await expect(current).toBeInViewport()

  await search.field().blur()
  await editor.page.keyboard.press('ControlOrMeta+Backslash')
  await expect(search.panel()).toBeHidden()
  await editor.page.keyboard.press('ControlOrMeta+Backslash')
  await expect(search.panel().getByRole('status')).toHaveText('60 of 60')
  await expect(current).toBeInViewport()
})

test('marks every match on the canvas, the current one in its own color', async () => {
  const { textIds } = await search.seed([
    'Pencil and pencil',
    'a PENCIL',
    'große pencil',
    'a turned pencil'
  ])
  await search.find('pencil')
  await expect(search.results()).toHaveCount(5)
  // Rows can be listed before the search selects the first match and moves the view to it.
  await expect.poll(search.selectedIds).toEqual([textIds[0]])
  await search.clearSelection()
  await showView(editor.page, { panX: 0, panY: 0, zoom: 1 })
  await waitForSettledScene(editor.page)
  expect(await editor.canvas.screenshotCanvasRegion(360, 280)).toMatchSnapshot('marks.png', {
    maxDiffPixelRatio: 0.002
  })
})

test('finds layers by name and narrows them to a type', async () => {
  const { cardId } = await search.seed(['Pencil', 'unrelated'], 'Pencil card')
  await search.find('pencil')
  await expect(search.results()).toHaveCount(2)
  await search.choose('menuitemradio', 'Frame / Group')
  await expect(search.results()).toHaveCount(1)
  await expect.poll(search.selectedIds).toEqual([cardId])
})

test('replaces one match and goes to the next, or all of them in one undo step', async () => {
  const { textIds } = await search.seed(['Pencil and pencil', 'a PENCIL'])
  const texts = () => search.textsOf(textIds)
  await search.find('pencil')
  await search.choose('menuitemcheckbox', 'Replace')
  await expect(search.panel().getByRole('textbox', { name: 'Replace with' })).toBeFocused()
  await editor.page.keyboard.type('pen')
  await search.panel().getByRole('button', { name: 'Replace', exact: true }).click()
  await expect.poll(texts).toEqual(['Pen and pencil', 'a PENCIL'])

  await search.panel().getByRole('button', { name: 'Replace all' }).click()
  await expect.poll(texts).toEqual(['Pen and pen', 'a PEN'])
  await editor.canvas.undo()
  await expect.poll(texts).toEqual(['Pen and pencil', 'a PENCIL'])
})
