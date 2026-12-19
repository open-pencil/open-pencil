import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

function panel() {
  return editor.page.getByTestId('pages-panel')
}

function button(name: string) {
  return panel().getByRole('button', { name, exact: true })
}

async function menu(folder: string, action: string) {
  await button(folder).click({ button: 'right' })
  await editor.page.getByRole('menuitem', { name: action, exact: true }).click()
}

async function nameItem(name: string) {
  const input = panel().getByRole('textbox')
  await expect(input).toBeFocused()
  await input.fill(name)
  await input.press('Enter')
  await expect(button(name)).toBeVisible()
}

test('nested page search leaves collapse intact and removing a folder keeps its pages', async () => {
  await button('New folder').click()
  await nameItem('Work')
  await menu('Work', 'New folder')
  await nameItem('Drafts')
  await menu('Drafts', 'New page')
  await panel().locator('[data-page-id][data-parent-id]').dblclick()
  await nameItem('Storyboard')
  await button('Work').click()
  await expect(button('Storyboard')).toHaveCount(0)

  await editor.page.getByTestId('left-panel-assets-tab').click()
  await editor.page.getByTestId('left-panel-layers-tab').click()
  await expect(button('Work')).toHaveAttribute('aria-expanded', 'false')
  await button('Search pages').click()
  const search = panel().getByRole('searchbox')
  await search.fill('story')
  await expect(button('Drafts')).toBeVisible()
  await expect(button('Storyboard')).toBeVisible()
  await search.press('Escape')
  await expect(button('Storyboard')).toHaveCount(0)

  await button('Work').click()
  await menu('Drafts', 'Remove folder, keep contents')
  await expect(button('Drafts')).toHaveCount(0)
  await expect(button('Storyboard')).toBeVisible()
  await button('Work').click()
  await expect(button('Storyboard')).toHaveCount(0)
  editor.canvas.assertNoErrors()
})

test('group selected pages and drag one back to the root', async () => {
  await panel().getByTestId('pages-add').click()
  const pages = panel().getByTestId('pages-item')
  await pages.first().click({ modifiers: ['ControlOrMeta'] })
  await pages.last().click({ modifiers: ['ControlOrMeta'] })
  await button('Group selected pages').click()
  await nameItem('Grouped')
  const nested = panel().locator('[data-page-id][data-parent-id]')
  await expect(nested).toHaveCount(2)
  await pages.first().dragTo(button('Grouped'), { targetPosition: { x: 12, y: 1 } })
  await expect(nested).toHaveCount(1)
  await pages.first().dragTo(button('Grouped'))
  await expect(nested).toHaveCount(2)

  await button('New folder').click()
  await nameItem('Archive')
  await button('Grouped').dragTo(button('Archive'))
  await button('Archive').click()
  await expect(button('Grouped')).toHaveCount(0)
  await button('Archive').click()
  await expect(button('Grouped')).toBeVisible()
  await expect(nested).toHaveCount(2)
  editor.canvas.assertNoErrors()
})
