import type { Page } from '@playwright/test'

import { CHATGPT_DESIGN_MODEL, seedChatGPTDesignModel } from '#tests/helpers/chat/design-model'
import { expect, test } from '#tests/helpers/chat/fixture'

const modelRow = (page: Page) =>
  page.locator('[data-model-id]').filter({ hasText: CHATGPT_DESIGN_MODEL })
const option = (page: Page) => page.getByRole('option', { name: new RegExp(CHATGPT_DESIGN_MODEL) })
const itsIcon = (page: Page) => option(page).getByLabel('Image generation')

test('image generation stays off until it is turned on from the capabilities', async ({ chat }) => {
  const page = chat.page
  await seedChatGPTDesignModel(page, 'plus')
  await chat.chatTab.click()

  await expect(chat.profileTrigger).toBeVisible()
  await chat.profileTrigger.click()
  await expect(option(page)).toBeVisible()
  await expect(itsIcon(page)).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The switch sits in the row that says what it spends, and it applies at once.
  await chat.openModelSettings()
  await expect(modelRow(page).getByTestId('model-capability-image-generation')).toHaveCount(0)
  await modelRow(page).click()
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Turn off', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  // Cancel drops the profile draft, not the tool-access setting.
  await expect(modelRow(page).getByTestId('model-capability-image-generation')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save model', exact: true })).toBeHidden()
  await page.getByTestId('app-settings-done').click()

  await chat.profileTrigger.click()
  await expect(itsIcon(page)).toBeVisible()
})

test('a Free plan is told it needs a paid plan and gets no switch', async ({ chat }) => {
  const page = chat.page
  await seedChatGPTDesignModel(page, 'free')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByTestId('settings-section-ai').click()
  await modelRow(page).click()

  const row = page.locator('[data-slot="settings-row"]').filter({
    hasText: 'Image generation'
  })
  await expect(row).toBeVisible()
  await expect(row.getByRole('button')).toHaveCount(0)
})
