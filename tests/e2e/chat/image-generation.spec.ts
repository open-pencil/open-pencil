import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/** A Design model on a ChatGPT sign-in, as Settings saves one. */
async function seedChatGPTDesign(page: Page, plan: string): Promise<void> {
  await page.evaluate(async (planType) => {
    const modelsPath = '/src/app/ai/models/index.ts'
    const catalogPath = '/src/app/ai/models/catalog/index.ts'
    const credentialPath = '/src/app/ai/providers/chatgpt/credential.ts'
    const models = await import(modelsPath)
    const { listCatalogModels } = await import(catalogPath)
    const { serializeChatGPTCredential } = await import(credentialPath)
    const draft = models.createModelProfileDraft()
    draft.name = 'ChatGPT design'
    draft.providerID = 'chatgpt'
    // The first model the picker offers for the provider.
    const first = (await listCatalogModels('chatgpt'))[0]
    if (!first) throw new Error('The catalog lists no ChatGPT model')
    draft.modelID = first.id
    draft.capabilities = ['tools', 'vision']
    const profile = models.saveModelProfileDraft(draft)
    await models.setModelConnectionAPIKey(
      profile.connectionId,
      serializeChatGPTCredential({
        access: 'access-1',
        refresh: 'refresh-1',
        expires: Date.now() + 60 * 60 * 1000,
        accountId: 'acct-1',
        email: 'person@example.com',
        plan: planType
      })
    )
    models.setModelRoleAssignment('design', profile.id)
  }, plan)
}

const modelRow = (page: Page) =>
  page.locator('[data-model-id]').filter({ hasText: 'ChatGPT design' })
const option = (page: Page) => page.getByRole('option', { name: /ChatGPT design/ })
const itsIcon = (page: Page) => option(page).getByLabel('Image generation')

test('image generation stays off until it is turned on from the capabilities', async ({ chat }) => {
  const page = chat.page
  await seedChatGPTDesign(page, 'plus')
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
  await seedChatGPTDesign(page, 'free')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByTestId('settings-section-ai').click()
  await modelRow(page).click()

  const row = page.locator('[data-slot="settings-row"]').filter({
    hasText: 'Image generation'
  })
  await expect(row).toBeVisible()
  await expect(row.getByRole('button')).toHaveCount(0)
})
