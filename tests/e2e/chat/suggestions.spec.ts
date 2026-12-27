import { expect, test } from '#tests/helpers/chat/fixture'

test('an example request fills the message field without sending it', async ({
  configuredChat: chat
}) => {
  const suggestions = chat.page.getByTestId('chat-prompt-suggestions')
  await suggestions.getByRole('button', { name: 'Screens' }).click()
  await suggestions.getByRole('button', { name: 'Dashboard' }).click()

  await expect(chat.input).toHaveText(/^Design an analytics dashboard/)
  await expect(chat.input).toBeFocused()
  await expect(chat.page.getByTestId('chat-message-user')).toHaveCount(0)

  // Once a message goes, the conversation takes the examples' place.
  await chat.input.press('Enter')
  await expect(chat.userMessage()).toHaveText(/^Design an analytics dashboard/)
  await expect(suggestions).toHaveCount(0)
})

test('a page with layers is offered what to do with them', async ({ configuredChat: chat }) => {
  const { page } = chat
  const suggestions = page.getByTestId('chat-prompt-suggestions')
  await expect(suggestions.getByRole('button', { name: 'Review' })).toHaveCount(0)

  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('No store')
    store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Hero',
      width: 200,
      height: 120
    })
  })

  await suggestions.getByRole('button', { name: 'Review' }).click()
  await expect(
    suggestions.getByRole('button', { name: 'Find and fix inconsistencies' })
  ).toBeVisible()
  await suggestions.getByRole('button', { name: 'All examples' }).click()
  await expect(suggestions.getByRole('button', { name: 'Screens' })).toBeVisible()
})

test('example requests can be turned off in Settings', async ({ configuredChat: chat }) => {
  const { page } = chat
  await expect(page.getByTestId('chat-prompt-suggestions')).toBeVisible()

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
  await page.getByTestId('settings-section-ai').click()
  await page.getByRole('switch', { name: 'Example requests' }).click()
  await page.getByTestId('app-settings-done').click()

  await expect(page.getByTestId('chat-empty-state')).toBeVisible()
  await expect(page.getByTestId('chat-prompt-suggestions')).toHaveCount(0)
})
