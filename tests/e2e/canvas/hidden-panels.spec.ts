import type { Locator, Page } from '@playwright/test'

import { expect, test as base } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { nameDocument } from '#tests/helpers/tabs/name'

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

test('a preview beside another view has no tools to show', async ({ editor }) => {
  const view = editor.getByRole('menuitem', { name: 'View', exact: true })
  await view.click()
  await editor.getByRole('menuitem', { name: 'Split right' }).click()
  await hidePanels(editor)
  await expect(button(editor, 'Hide toolbar')).toBeVisible()

  await editor.keyboard.press('ControlOrMeta+Alt+Enter')
  await expect(toolbar(editor)).toHaveCount(0)
  await expect(button(editor, /^Show UI/)).toBeVisible()
  await expect(button(editor, /^(Hide|Show) toolbar$/)).toHaveCount(0)
})

/** How far the toolbar starts below the pill; negative when they meet. */
async function spaceUnder(pill: Locator, tools: Locator) {
  const above = await pill.boundingBox()
  const below = await tools.boundingBox()
  if (!above || !below) throw new Error('The pill and the toolbar must both show')
  return below.y - (above.y + above.height)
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

    test('the tools keep under the pill, which never moves', async ({ editor }) => {
      const pill = editor.locator('[data-mode="collapsed"]')
      const tools = toolbar(editor)
      await hidePanels(editor)
      await expect.poll(() => spaceUnder(pill, tools)).toBeGreaterThan(0)
      const corner = await pill.boundingBox()

      await dockTo(editor, 'Position', 'Left')
      await expect(tools).toHaveAttribute('aria-orientation', 'vertical')
      await expect.poll(() => spaceUnder(pill, tools)).toBeGreaterThan(0)
      await expect(tools).toBeInViewport({ ratio: 1 })

      await button(editor, 'Hide toolbar').click()
      await expect(tools).toHaveCount(0)
      expect(await pill.boundingBox()).toEqual(corner)

      // With the panels back there is no pill, so the tools take their own place again.
      await button(editor, 'Show toolbar').click()
      const under = await tools.boundingBox()
      await showPanels(editor)
      await expect.poll(async () => (await tools.boundingBox())?.y).toBeLessThan(under?.y ?? 0)
    })

    test('a short window keeps the last tool within reach under the pill', async ({ editor }) => {
      const pill = editor.locator('[data-mode="collapsed"]')
      const tools = toolbar(editor)
      await hidePanels(editor)
      await dockTo(editor, 'Position', 'Left')
      await dockTo(editor, 'Alignment', 'Middle')
      await editor.setViewportSize({ width: 1280, height: 420 })
      await expect.poll(() => spaceUnder(pill, tools)).toBeGreaterThan(0)
      await expect(tools).toBeInViewport({ ratio: 1 })
      const last = tools.getByRole('button').last()
      await last.scrollIntoViewIfNeeded()
      await expect(last).toBeInViewport({ ratio: 1 })
    })

    test('a long document name keeps its buttons in view, above the tools', async ({ editor }) => {
      await nameDocument(editor, 'A long document name '.repeat(20))
      const pill = editor.locator('[data-mode="collapsed"]')
      await hidePanels(editor)
      // A canvas too narrow for the pill and the tools side by side still parts them.
      await editor.setViewportSize({ width: 780, height: 800 })
      for (const side of ['Right', 'Top']) {
        await dockTo(editor, 'Position', side)
        await expect.poll(() => spaceUnder(pill, toolbar(editor))).toBeGreaterThan(0)
      }
      await expect(button(editor, 'Hide toolbar')).toBeInViewport({ ratio: 1 })
    })
  })
}
