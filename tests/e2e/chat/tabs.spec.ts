import { expect, test as chatTest } from '#tests/helpers/chat/fixture'
import {
  recordNotifications,
  shownNotifications,
  turnOnNotification
} from '#tests/helpers/notifications'

/** Chats on a page whose notifications are recorded, which say when a reply in the back ends. */
const test = chatTest.extend({
  page: async ({ page }, use) => {
    await recordNotifications(page)
    await use(page)
  }
})

test('a reply goes on while another tab is in front, and the message waiting for it goes next', async ({
  configuredChat: chat,
  page
}) => {
  await turnOnNotification(page, 'A reply finished')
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

  // The first document's reply finishes in the back, and the message that waited for it goes
  // next; each reply's notification says so while the other document is in front.
  await page.evaluate(() => window.dispatchEvent(new Event('mock-chat-continue')))
  await expect.poll(() => shownNotifications(page)).toHaveLength(2)
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')

  await chatDocument.click()
  await chat.chatTab.click()
  const reply = page.getByTestId('chat-message-assistant').first()
  await expect(reply).toContainText('Line 41')
  await expect(page.getByTestId('chat-interrupted')).toHaveCount(0)
  await expect(page.getByTestId('chat-message-user')).toHaveCount(2)
  await expect(page.getByTestId('chat-message-user').last()).toContainText('Then make it blue')
  await expect(page.getByTestId('chat-queued-message')).toHaveCount(0)
})
