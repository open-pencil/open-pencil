import type { Page } from '@playwright/test'

import { expect, test as chatTest } from '#tests/helpers/chat/fixture'

/**
 * Shortcuts read the platform from `navigator.platform` before the user agent, as on a real
 * machine, so a spec that plays another platform sets both; Playwright sets only the agent.
 */
const test = chatTest.extend<{ navigatorPlatform: string }>({
  navigatorPlatform: ['', { option: true }],
  page: async ({ page, navigatorPlatform }, use) => {
    if (navigatorPlatform) {
      await page.addInitScript((platform) => {
        Object.defineProperty(Navigator.prototype, 'platform', { get: () => platform })
      }, navigatorPlatform)
    }
    await use(page)
  }
})

/** The mock streams two lines, then waits for this event before it finishes the reply. */
async function finishPausedReply(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('mock-chat-continue')))
}

for (const { platform, navigatorPlatform, userAgent, shortcut } of [
  {
    platform: 'macOS',
    navigatorPlatform: 'MacIntel',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    shortcut: '⌥↵'
  },
  {
    platform: 'Windows',
    navigatorPlatform: 'Win32',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    shortcut: 'Alt+Enter'
  },
  {
    platform: 'Linux',
    navigatorPlatform: 'Linux x86_64',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    shortcut: 'Alt+Enter'
  }
]) {
  test.describe(platform, () => {
    test.use({ userAgent, navigatorPlatform })

    test('a message written while the agent works waits, then goes next', async ({
      configuredChat: chat
    }) => {
      const { page } = chat
      await chat.submit('paused short stream')
      // The mock has streamed its first lines and now waits for `finishPausedReply`.
      await expect(chat.assistantMessage()).toContainText('Line 1')
      await expect(chat.input.locator('.cm-placeholder')).toContainText(shortcut)

      await chat.input.click()
      await page.keyboard.type('Make it blue')
      await page.keyboard.press('Enter')
      const queued = page.getByTestId('chat-queued-message')
      await expect(queued).toHaveAttribute('data-kind', 'steer')
      await expect(queued).toContainText('Make it blue')

      await page.keyboard.type('Then add a caption')
      await page.keyboard.press('Alt+Enter')
      await expect(queued).toHaveCount(2)
      await expect(queued.nth(1)).toHaveAttribute('data-kind', 'follow-up')

      await finishPausedReply(page)
      await expect(page.getByTestId('chat-message-user')).toHaveCount(3)
      await expect(page.getByTestId('chat-message-user').nth(1)).toContainText('Make it blue')
      await expect(page.getByTestId('chat-message-user').nth(2)).toContainText('Then add a caption')
      await expect(queued).toHaveCount(0)
    })
  })
}

test('Up takes waiting messages back to edit', async ({ configuredChat: chat }) => {
  const { page } = chat
  await chat.submit('paused short stream')
  await expect(chat.assistantMessage()).toContainText('Line 1')
  await chat.input.click()
  await page.keyboard.type('Make it blue')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(1)

  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(0)
  await expect(chat.input).toContainText('Make it blue')
  await finishPausedReply(page)
})

test('Escape stops the reply and sends what waits at once', async ({ configuredChat: chat }) => {
  const { page } = chat
  await chat.submit('paused short stream')
  await expect(chat.assistantMessage()).toContainText('Line 1')
  await chat.input.click()
  await page.keyboard.type('Actually, make it red')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(1)

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('chat-message-user').nth(1)).toContainText('Actually, make it red')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(0)
})

test('a message waiting in the floating chat goes once the side panels are back', async ({
  configuredChat: chat
}) => {
  const { page } = chat
  const showPanels = (show: boolean) =>
    page.evaluate((showUI) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      store.state.showUI = showUI
    }, show)
  await chat.designTab.click()
  await showPanels(false)
  await expect(chat.designTab).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+j')
  await chat.submit('paused short stream')
  await expect(chat.assistantMessage()).toContainText('Line 1')
  await finishPausedReply(page)
  await page.getByTestId('chat-regenerate').click()
  await expect(page.getByTestId('chat-regenerate')).toHaveCount(0)
  await expect(chat.assistantMessage()).toContainText('Line 1')
  await chat.input.click()
  await page.keyboard.type('Make it blue')
  await page.keyboard.press('Alt+Enter')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(1)

  await showPanels(true)
  await expect(chat.designTab).toHaveAttribute('data-state', 'active')
  await expect(page.getByTestId('chat-panel')).toBeAttached()
  await finishPausedReply(page)
  await expect(page.locator('html')).toHaveAttribute('data-last-chat-request', /Make it blue/)
})
