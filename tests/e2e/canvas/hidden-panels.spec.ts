import type { Locator, Page } from '@playwright/test'

import { expect, test as base } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const test = base.extend<{ editor: Page }>({
  editor: async ({ page }, use) => {
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    await use(page)
  }
})

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const toolbar = (page: Page) => page.getByTestId('toolbar')

async function hidePanels(page: Page) {
  await page.keyboard.press('ControlOrMeta+Backslash')
  await expect(button(page, /^Show UI/)).toBeVisible()
}

async function showPanels(page: Page) {
  await button(page, /^Show UI/).click()
  await expect(button(page, /^Show UI/)).toHaveCount(0)
}

test('a design keeps its tools when the panels hide', async ({ editor }) => {
  await hidePanels(editor)
  await expect(toolbar(editor)).toBeVisible()
  await showPanels(editor)
  await expect(toolbar(editor)).toBeVisible()
})

test('the pill hides the tools and shows them again', async ({ editor }) => {
  await hidePanels(editor)
  await button(editor, 'Hide toolbar').click()
  await expect(toolbar(editor)).toHaveCount(0)

  // The panels always come with their tools, and the choice holds the next time they hide.
  await showPanels(editor)
  await expect(toolbar(editor)).toBeVisible()
  await hidePanels(editor)
  await expect(toolbar(editor)).toHaveCount(0)

  await button(editor, 'Show toolbar').click()
  await expect(toolbar(editor)).toBeVisible()
})

/** The gap between two boxes on the axis that parts them; negative when they overlap. */
async function gap(pill: Locator, tools: Locator) {
  const a = await pill.boundingBox()
  const b = await tools.boundingBox()
  if (!a || !b) throw new Error('The pill and the toolbar must both show')
  return Math.max(
    a.x - (b.x + b.width),
    b.x - (a.x + a.width),
    a.y - (b.y + b.height),
    b.y - (a.y + a.height)
  )
}

async function dockTo(page: Page, group: 'Position' | 'Alignment', name: string) {
  await toolbar(page).click({ button: 'right' })
  await page
    .getByRole('group', { name: group })
    .getByRole('menuitemradio', { name, exact: true })
    .click()
}

for (const interfaceScale of [100, 150]) {
  test.describe(`at ${interfaceScale}% interface size`, () => {
    test.use({
      storageState: async ({ baseURL }, use) => {
        if (!baseURL) throw new Error('Browser test baseURL is required')
        const preferences = {
          version: 1,
          onboarding: { aiSetup: 'done' },
          appearance: { interfaceScale },
          toolbarDock: { side: 'top', align: 'start' }
        }
        await use({
          cookies: [],
          origins: [
            {
              origin: new URL(baseURL).origin,
              localStorage: [
                { name: 'open-pencil:preferences:v1', value: JSON.stringify(preferences) }
              ]
            }
          ]
        })
      }
    })

    test('the pill keeps clear of the tools as they move and hide', async ({ editor }) => {
      const pill = editor.locator('[data-mode="collapsed"]')
      const tools = toolbar(editor)
      await hidePanels(editor)
      await button(editor, 'Hide toolbar').click()
      await expect(tools).toHaveCount(0)
      const corner = await pill.boundingBox()

      await button(editor, 'Show toolbar').click()
      await expect.poll(() => gap(pill, tools)).toBeGreaterThan(0)
      await dockTo(editor, 'Position', 'Left')
      await expect(tools).toHaveAttribute('aria-orientation', 'vertical')
      await expect.poll(() => gap(pill, tools)).toBeGreaterThan(0)

      // Without the tools the pill goes back to its corner.
      await button(editor, 'Hide toolbar').click()
      await expect(tools).toHaveCount(0)
      await expect.poll(() => pill.boundingBox()).toEqual(corner)
    })

    test('a long document name ends before tools on the right', async ({ editor }) => {
      await editor.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (store) store.state.documentName = 'A long document name '.repeat(20)
      })
      const pill = editor.locator('[data-mode="collapsed"]')
      await hidePanels(editor)
      await dockTo(editor, 'Position', 'Right')
      await expect(toolbar(editor)).toHaveAttribute('aria-orientation', 'vertical')
      await expect.poll(() => gap(pill, toolbar(editor))).toBeGreaterThan(0)
      await expect(button(editor, 'Hide toolbar')).toBeInViewport({ ratio: 1 })
    })
  })
}
