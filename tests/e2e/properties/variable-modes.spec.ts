import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditorSetup()

test('Apply variable mode sets a frame’s theme for what is in it, shows it as a row, and Auto clears it', async () => {
  const ids = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const { graph } = store
    const theme = graph.createCollection('Theme')
    graph.renameMode(theme.id, theme.defaultModeId, 'Light')
    graph.createMode(theme.id, 'Dark')
    // Nothing binds a Theme variable yet: the menu is there to pick the theme first.
    const frame = store.createShape('FRAME', 100, 100, 200, 160)
    const card = store.createShape('RECTANGLE', 20, 20, 80, 80, frame)
    store.select([frame])
    return { frame, card, theme: theme.id }
  })
  const modeOf = (id: string) =>
    editor.page.evaluate(
      ({ id, collection }) => {
        const graph = window.openPencil?.getStore?.().graph
        const modeId = graph?.getNodeVariableModeId(id, collection)
        return graph?.variableCollections.get(collection)?.modes.find((m) => m.modeId === modeId)
          ?.name
      },
      { id, collection: ids.theme }
    )

  const appearance = propertySection(editor.page, 'Appearance')
  const row = appearance.locator('[data-variable-mode-row]')
  await expect(row).toHaveCount(0)

  await appearance.getByRole('button', { name: 'Apply variable mode' }).click()
  await editor.page.getByRole('menuitem', { name: 'Theme' }).press('ArrowRight')
  await expect(editor.page.getByRole('menuitemradio', { name: 'Auto (Light)' })).toBeChecked()
  await editor.page.getByRole('menuitemradio', { name: 'Dark', exact: true }).press('Enter')
  const select = row.getByRole('combobox', { name: 'Theme' })
  await expect(select).toHaveText('Dark')
  expect(await modeOf(ids.card)).toBe('Dark')

  await select.click()
  await editor.page.getByRole('option', { name: 'Auto (Light)', exact: true }).click()
  await expect(row).toHaveCount(0)
  expect(await modeOf(ids.frame)).toBe('Light')
  editor.canvas.assertNoErrors()
})
