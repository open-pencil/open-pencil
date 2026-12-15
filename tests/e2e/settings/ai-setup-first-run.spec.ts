import { allowAppBoot, APP_BOOT_TIMEOUT_MS, expect, test } from '#tests/e2e/fixtures'
import { waitForDemo } from '#tests/helpers/demo'

// `?test` suppresses the first-run offer, so these load the app as a person would, with none
// of the stored preferences the other browser tests start from.
test.use({ storageState: { cookies: [], origins: [] } })

test('a fresh install offers guided AI setup once and remembers skipping it', async ({ page }) => {
  // These load the app themselves, so each start gets the app's own startup budget.
  allowAppBoot()
  await page.goto('/')
  // The offer is made while the workspace starts, over Home, where a first run begins.
  const setup = page.getByTestId('ai-setup-dialog')
  await expect(setup.getByRole('heading', { name: 'Welcome to OpenPencil' })).toBeVisible({
    timeout: APP_BOOT_TIMEOUT_MS
  })
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await setup.getByRole('button', { name: 'Start designing' }).click()
  await expect(setup).toHaveCount(0)

  allowAppBoot()
  await page.reload()
  await expect(page.getByTestId('recent-files-home')).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
  await expect(setup).toHaveCount(0)
})

test('a first visit to the demo offers the welcome without pointing to the tour', async ({
  page
}) => {
  allowAppBoot()
  await page.goto('/demo')
  await waitForDemo(page)
  const setup = page.getByTestId('ai-setup-dialog')
  await expect(setup.getByRole('heading', { name: 'Welcome to OpenPencil' })).toBeVisible()
  await expect(setup.getByTestId('ai-setup-tour')).toHaveCount(0)
})

const CONFIGURED_MODEL_SETTINGS = {
  version: 1,
  connections: [
    {
      id: 'connection-anthropic',
      providerID: 'anthropic',
      customBaseURL: '',
      customAPIType: 'completions',
      credentialProfileId: 'connection-anthropic'
    }
  ],
  models: [
    {
      id: 'model-sonnet',
      name: 'Claude Sonnet 5',
      connectionId: 'connection-anthropic',
      modelID: 'claude-sonnet-5',
      customModelID: '',
      capabilities: ['tools', 'vision']
    }
  ],
  assignments: { design: 'model-sonnet', review: 'design', fast: 'design', vision: 'design' }
}

test.describe('an install with a configured model', () => {
  test.use({
    storageState: async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('Browser test baseURL is required')
      await use({
        cookies: [],
        origins: [
          {
            origin: new URL(baseURL).origin,
            localStorage: [
              {
                name: 'open-pencil:ai-model-settings',
                value: JSON.stringify(CONFIGURED_MODEL_SETTINGS)
              }
            ]
          }
        ]
      })
    }
  })

  test('never sees the first-run offer', async ({ page }) => {
    allowAppBoot()
    await page.goto('/')
    await expect(page.getByTestId('recent-files-home')).toBeVisible({
      timeout: APP_BOOT_TIMEOUT_MS
    })
    await expect(page.getByTestId('ai-setup-dialog')).toHaveCount(0)
  })
})
