import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { getNodeById, getSelectedNode } from '#tests/helpers/store'
import { toolbarToolTestId } from '#tests/helpers/test-ids'

/** Work in a tab that another tab replaces on screen is still there when the tab comes back. */
const editor = useEditorSetup()

const tabs = () => editor.page.getByTestId('tabbar-tab')
const codeEditor = () => editor.page.locator('[data-slot="code-editor"] .cm-content')

test.beforeEach(async () => {
  await editor.page.reload()
  await editor.canvas.waitForInit()
})

/** Draws a rectangle, which leaves it selected, and returns its ID. */
async function drawSelectedLayer(): Promise<string> {
  await editor.canvas.drawRect(100, 100, 200, 150)
  return expectDefined(await getSelectedNode(editor.page), 'drawn layer').id
}

/** Opens another design in front, then brings the first document back. */
async function visitAnotherTab(away: () => Promise<void> = async () => undefined) {
  await editor.page.getByTestId('tabbar-new').click()
  await editor.page.getByTestId('home-new-design').click()
  await expect(tabs().last()).toHaveAttribute('aria-selected', 'true')
  await away()
  await tabs().first().click()
  await expect(tabs().first()).toHaveAttribute('aria-selected', 'true')
  await editor.canvas.waitForInit()
}

test('code that does not compile yet is still in the editor', async () => {
  await drawSelectedLayer()
  await editor.page.getByTestId('properties-tab-code').click()
  await expect(codeEditor()).toBeVisible()
  await codeEditor().fill('<Frame name="Half written"')
  await expect(editor.page.getByTestId('code-panel-error')).toBeVisible()

  await visitAnotherTab()
  await editor.page.getByTestId('properties-tab-code').click()
  await expect(codeEditor()).toHaveText('<Frame name="Half written"')
})

test('a comment being written keeps its pin and text', async () => {
  await visitAnotherTab()
  await editor.page.getByTestId(toolbarToolTestId('COMMENT')).click()
  const box = expectDefined(await editor.canvas.canvas.boundingBox(), 'canvas bounds')
  await editor.page.mouse.click(box.x + 300, box.y + 200)
  const composer = editor.page.getByRole('textbox', { name: 'Add a comment' })
  await expect(composer).toBeFocused()
  await composer.fill('Check this spacing')

  await editor.page.keyboard.press('Control+Tab')
  await expect(tabs().last()).toHaveAttribute('aria-selected', 'true')
  await editor.page.keyboard.press('Control+Tab')
  await expect(tabs().first()).toHaveAttribute('aria-selected', 'true')
  await expect(editor.page.getByRole('textbox', { name: 'Add a comment' })).toHaveValue(
    'Check this spacing'
  )
})

test('a click on another tab keeps the comment being written, as a shortcut does', async () => {
  await visitAnotherTab()
  await editor.page.getByTestId(toolbarToolTestId('COMMENT')).click()
  const box = expectDefined(await editor.canvas.canvas.boundingBox(), 'canvas bounds')
  await editor.page.mouse.click(box.x + 300, box.y + 200)
  const composer = editor.page.getByRole('textbox', { name: 'Add a comment' })
  await expect(composer).toBeFocused()
  await composer.fill('Check this spacing')

  await tabs().last().click()
  await expect(tabs().last()).toHaveAttribute('aria-selected', 'true')
  // The other document shows no card, nor this one's draft.
  await expect(editor.page.getByRole('textbox', { name: 'Add a comment' })).toHaveCount(0)
  await tabs().first().click()
  await expect(editor.page.getByRole('textbox', { name: 'Add a comment' })).toHaveValue(
    'Check this spacing'
  )
})

test('a number typed and not yet committed reaches its document when a shortcut switches tabs', async () => {
  await visitAnotherTab()
  const id = await drawSelectedLayer()
  const width = () => editor.page.getByRole('spinbutton', { name: 'Width', exact: true })
  await width().focus()
  await width().fill('240')
  await expect(width()).toBeFocused()
  // The shortcut switches tabs without the click that would blur the field first.
  await editor.page.keyboard.press('Control+Tab')
  await expect(tabs().last()).toHaveAttribute('aria-selected', 'true')
  await tabs().first().click()
  await editor.canvas.waitForInit()
  expect((await getNodeById(editor.page, id))?.width).toBe(240)
})
