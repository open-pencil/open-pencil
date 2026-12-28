import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear()

const byId = (id: string) => editor.page.getByTestId(id)
const toggleUI = () => editor.page.keyboard.press('ControlOrMeta+Backslash')

async function hidePanels() {
  await toggleUI()
  await expect(byId('editor-show-ui')).toBeVisible()
}

async function showPanels() {
  await byId('editor-show-ui').click()
  await expect(byId('editor-show-ui')).toHaveCount(0)
}

test('a design keeps its tools when the panels hide', async () => {
  await hidePanels()
  await expect(byId('toolbar')).toBeVisible()
  await showPanels()
  await expect(byId('toolbar')).toBeVisible()
})

test('the pill hides the tools and shows them again', async () => {
  await hidePanels()
  await byId('editor-toggle-toolbar').click()
  await expect(byId('toolbar')).toHaveCount(0)

  // The panels always come with their tools, and the choice holds the next time they hide.
  await showPanels()
  await expect(byId('toolbar')).toBeVisible()
  await hidePanels()
  await expect(byId('toolbar')).toHaveCount(0)

  await byId('editor-toggle-toolbar').click()
  await expect(byId('toolbar')).toBeVisible()
  await showPanels()
})
