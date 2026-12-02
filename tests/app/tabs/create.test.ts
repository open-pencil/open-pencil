import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import {
  closeTab,
  createDocumentTabWith,
  getActiveTabId,
  getTabById,
  openNewFileTab,
  switchTab
} from '@/app/tabs'

import { useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

describe('createDocumentTabWith', () => {
  test('the New file tab in front gives way once the document is ready', async () => {
    const picker = openNewFileTab()
    const tab = await createDocumentTabWith('board', () => Promise.resolve())

    expect(getTabById(picker.id)).toBeUndefined()
    expect(getActiveTabId()).toBe(tab.id)
    expect(tab.store.state.documentKind).toBe('board')
  })

  test('a document that fails closes and shows its New file tab again', async () => {
    const picker = openNewFileTab()
    await expect(
      createDocumentTabWith('board', async () => {
        throw new Error('disk full')
      })
    ).rejects.toThrow('disk full')

    expect(getTabById(picker.id)).toBe(picker)
    expect(getActiveTabId()).toBe(picker.id)
  })

  test('the document takes the front when its New file tab is shown again meanwhile', async () => {
    const picker = openNewFileTab()
    const tab = await createDocumentTabWith('slides', async () => {
      switchTab(picker.id)
    })

    expect(getTabById(picker.id)).toBeUndefined()
    expect(getActiveTabId()).toBe(tab.id)
  })

  test('a document closed meanwhile fails and leaves its New file tab', async () => {
    const picker = openNewFileTab()
    let created = ''
    await expect(
      createDocumentTabWith('board', async (tab) => {
        created = tab.id
        await closeTab(tab.id, 'discard')
      })
    ).rejects.toThrow('was closed before it was ready')

    expect(getTabById(created)).toBeUndefined()
    expect(getTabById(picker.id)).toBe(picker)
  })
})
