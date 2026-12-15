import { expect, test } from 'bun:test'

import { documentChat } from '@/app/ai/chat/document'
import { createEditorStore } from '@/app/editor/session/create'

test('each document has a chat of its own, which closing its tab ends', () => {
  const first = createEditorStore()
  const second = createEditorStore()

  const chat = documentChat(first)
  expect(documentChat(first)).toBe(chat)
  const other = documentChat(second)
  expect(other).not.toBe(chat)

  // What waits for one document's reply, or its composer's choices, never reach the other's.
  chat.queue.enqueueMessage(
    { modelText: 'Steer', displayText: 'Steer', images: [], nodes: [] },
    'steer'
  )
  chat.choices.chooseAgentOption('mode', 'plan')
  expect(other.queue.hasSteeringMessage()).toBe(false)
  expect(other.choices.chatAgentChoices.value).not.toHaveProperty('mode')

  // A closed tab's document gets a new chat if it is ever asked again, never the old one.
  first.dispose()
  expect(documentChat(first)).not.toBe(chat)
  second.dispose()
})
