import { afterEach, expect, test } from 'bun:test'

import { nextTick } from 'vue'

import { agentActivity } from '@/app/ai/chat/activity'
import { notePermission, noteReplyEnded } from '@/app/ai/chat/attention'
import { closeTab, createTab, getTabsSnapshot, switchTab } from '@/app/tabs'

const ended = { isAbort: false, isDisconnect: false, isError: false }

afterEach(async () => {
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
})

test('a reply that ends in a background tab marks it until the tab is shown', async () => {
  const background = createTab()
  createTab()

  noteReplyEnded(background.store, ended)
  expect(agentActivity(background.store)).toBe('finished')

  switchTab(background.id)
  await nextTick()
  expect(agentActivity(background.store)).toBeNull()
})

test('a reply that ends in the tab in front, or that the person stops, marks nothing', () => {
  const background = createTab()
  const front = createTab()

  noteReplyEnded(front.store, ended)
  noteReplyEnded(background.store, { ...ended, isAbort: true })

  expect(agentActivity(front.store)).toBeNull()
  expect(agentActivity(background.store)).toBeNull()
})

test('a failed reply outranks a finished one, and a waiting question outranks both', () => {
  const background = createTab()
  createTab()

  noteReplyEnded(background.store, { ...ended, isError: true })
  expect(agentActivity(background.store)).toBe('failed')

  notePermission(background.store, { id: 1, title: 'Run command', waiting: true })
  expect(agentActivity(background.store)).toBe('needs-you')
  notePermission(background.store, { id: 1, title: 'Run command', waiting: false })
  expect(agentActivity(background.store)).toBe('failed')
})

// A reply stopped while its agent waited on a question would otherwise mark its tab for good.
test('a reply that ends, however it ends, waits on nothing any more', () => {
  const tab = createTab()
  notePermission(tab.store, { id: 7, title: 'Edit file', waiting: true })

  noteReplyEnded(tab.store, { ...ended, isAbort: true })

  expect(agentActivity(tab.store)).toBeNull()
})
