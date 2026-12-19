import type { Page } from '@playwright/test'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear()

async function writeDesignJSX(page: Page, lines: string[]) {
  await page.getByTestId('properties-tab-code').click()
  const writeJSX = page.getByTestId('code-panel-root').getByRole('button', { name: 'Write JSX' })
  const content = page.locator('[data-slot="code-editor"] .cm-content')
  await expect(content.or(writeJSX)).toBeVisible()
  if (await writeJSX.isVisible()) await writeJSX.click()
  await content.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(lines.join('\n'))
}

test("the Design JSX editor flags props an element does not take, and accepts each element's own", async () => {
  const page = editor.page
  await writeDesignJSX(page, [
    '<Frame w={400} h={300}>',
    '  <Shape name="a" kind="diamond" textSize="large" typeface="bookish">A</Shape>',
    '  <Sticky color="yellow" author="Ada">Hi</Sticky>',
    '  <Connector from="a" to="a" line="curved" startCap="none" />',
    '  <Frame from="x" bogus={1} />',
    '</Frame>'
  ])
  await expect(page.locator('.cm-lintRange-warning')).toHaveText(['from', 'bogus'])
})

test('diagnostics already shown follow a change of the interface language', async () => {
  const page = editor.page
  await writeDesignJSX(page, ['<Frame bogus={1} />'])
  const unknownProp = page.locator('.cm-lintRange-warning', { hasText: 'bogus' })
  const tooltip = page.locator('.cm-tooltip-lint')
  await unknownProp.hover()
  await expect(tooltip).toContainText('Unknown OpenPencil property “bogus”.')

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-language').click()
  await page.getByRole('option', { name: 'Русский', exact: true }).click()
  await expect(page.getByTestId('app-settings-dialog')).toContainText('Настройки')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('app-settings-dialog')).toBeHidden()

  await unknownProp.hover()
  await expect(tooltip).toContainText('Неизвестное свойство OpenPencil «bogus».')
})
