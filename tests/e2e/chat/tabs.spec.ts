import { expect, test } from '#tests/helpers/chat/fixture'

test('a reply goes on while another tab is in front, with the messages waiting for it', async ({
  configuredChat: chat,
  page
}) => {
  const tabs = page.getByTestId('tabbar-tab')
  const chatDocument = tabs.first()
  await chat.submit('Paused short stream')
  await expect(chat.assistantMessage()).toContainText('Line 1')
  // Written while the agent works, so it waits for the reply to end.
  await chat.submit('Then make it blue')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(1)

  await page.getByTestId('tabbar-new').click()
  await page.getByTestId('home-new-design').click()
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')

  // The first document's reply finishes in the back.
  await page.evaluate(() => window.dispatchEvent(new Event('mock-chat-continue')))
  await chatDocument.click()
  await chat.chatTab.click()
  const reply = page.getByTestId('chat-message-assistant').first()
  await expect(reply).toContainText('Line 41')
  await expect(page.getByTestId('chat-interrupted')).toHaveCount(0)
  // What waited goes out once the tab is back.
  await expect(page.getByTestId('chat-message-user')).toHaveCount(2)
  await expect(page.getByTestId('chat-message-user').last()).toContainText('Then make it blue')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(0)
})
