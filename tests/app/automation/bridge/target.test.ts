import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { forgetAgentChat, startAgentRun } from '@/app/ai/reply/run'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { createHomeTab, createTab, getActiveStore, getActiveTabId } from '@/app/tabs'
import { createTabIds } from '@/app/tabs/id'

const { handleRequest } = createAutomationCommandHandlers(makeFigmaFromStore)

function request(command: string, args: Record<string, unknown> = {}) {
  return handleRequest(getActiveStore(), command, args) as Promise<{
    ok: boolean
    result: unknown
    target?: { documentId: string }
  }>
}

beforeEach(() => {
  // The automation FigmaAPI reads the viewport size from the window.
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

describe('a document id that names no open document', () => {
  test('from another page load says so and points at list_documents', async () => {
    createTab()
    const otherPageLoadId = createTabIds('beef').next()

    await expect(request('selection', { document_id: otherPageLoadId })).rejects.toThrow(
      `Document "${otherPageLoadId}" is not open in this app window: it is from another window or tab, or from before the app reloaded. Call list_documents for the documents open here.`
    )
  })

  test('from this page load is not found', async () => {
    const doc = createTab()
    const unknownId = doc.id.replace(/\d+$/, '9999')

    await expect(request('selection', { document_id: unknownId })).rejects.toThrow(
      `Document "${unknownId}" not found`
    )
  })

  test('in no tab id form is not found', async () => {
    createTab()

    await expect(request('selection', { document_id: 'missing' })).rejects.toThrow(
      'Document "missing" not found'
    )
  })
})

// Home carries an empty editor the window never shows as a design: an agent's edits there were
// reported as done and could never be seen.
describe('automation while the selected tab is Home', () => {
  test('lists only the documents', async () => {
    const doc = createTab()
    const home = createHomeTab()

    const response = await request('list_documents')

    const { documents } = response.result as { documents: { id: string }[] }
    const ids = documents.map((entry) => entry.id)
    expect(ids).toContain(doc.id)
    expect(ids).not.toContain(home.id)
  })

  test('a call that names no document fails and names the open ones', async () => {
    const doc = createTab()
    const home = createHomeTab()

    await expect(request('eval', { code: 'figma.createRectangle()' })).rejects.toThrow(doc.id)
    expect(home.store.graph.getChildren(home.store.state.currentPageId)).toHaveLength(0)
  })

  test('a call naming Home finds no document', async () => {
    const home = createHomeTab()

    await expect(request('selection', { document_id: home.id })).rejects.toThrow(home.id)
  })

  test('a call naming a document works on it', async () => {
    const doc = createTab()
    createHomeTab()

    const response = await request('eval', {
      document_id: doc.id,
      code: 'figma.createRectangle(); return figma.currentPage.children.length'
    })

    expect(response.result).toBe(1)
    expect(response.target?.documentId).toBe(doc.id)
  })

  test('create_document opens a document and works on it', async () => {
    createHomeTab()

    const response = await request('create_document')

    expect(response.result).toEqual({ created: true })
    expect(response.target?.documentId).toBe(getActiveTabId())
  })

  test('create_document names the document it opens', async () => {
    createHomeTab()

    await request('create_document', { name: 'Landing page' })

    expect(getActiveStore().state.documentName).toBe('Landing page')
  })

  test('create_document refuses a blank name rather than leave the document unnamed', async () => {
    createHomeTab()

    await expect(request('create_document', { name: '   ' })).rejects.toThrow()
  })

  test('create_document sent without arguments still creates one', async () => {
    createHomeTab()

    const response = (await handleRequest(getActiveStore(), 'create_document', undefined)) as {
      target?: { documentId: string }
    }

    expect(response.target?.documentId).toBe(getActiveTabId())
  })
})

// An agent in a board's chat drew its flowchart in the design document the person had switched
// to: list_documents marked that one active and said nothing of the chat's own.
describe("list_documents for an app chat's agent", () => {
  test("marks the chat's document, not only the tab in front", async () => {
    const chatDocument = createTab()
    const front = createTab()
    const chat = 'a1b2c3d4e5f60718'
    startAgentRun(chatDocument.store, chat)
    try {
      const response = await request('list_documents', {
        agent: { session: 'session-1', kind: 'acp', chat }
      })

      const { documents } = response.result as {
        documents: { id: string; active: boolean; chat?: boolean }[]
      }
      expect(documents.find((entry) => entry.id === chatDocument.id)).toMatchObject({
        active: false,
        chat: true
      })
      expect(documents.find((entry) => entry.id === front.id)).toMatchObject({
        active: true,
        chat: false
      })
    } finally {
      forgetAgentChat(chat)
    }
  })

  test('marks nothing for a client outside the app', async () => {
    createTab()

    const response = await request('list_documents')

    const { documents } = response.result as { documents: Record<string, unknown>[] }
    expect(documents.every((entry) => !('chat' in entry))).toBe(true)
  })
})
