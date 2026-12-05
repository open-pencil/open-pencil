import type { Page, WebSocketRoute } from '@playwright/test'
import * as v from 'valibot'

import { automationMessageTextSchema, type AutomationMessage } from '@open-pencil/collab/automation'
import { expectDefined } from '@open-pencil/test-support/assert'

import type * as BridgeModule from '@/app/automation/bridge/server'

import { expect } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/** Open the app's real automation bridge with a test-owned socket and loopback file routes. */
export async function openAutomationBridge(page: Page) {
  const connected = Promise.withResolvers<WebSocketRoute>()
  const messages: AutomationMessage[] = []
  const path = '/test-automation-bridge'
  await page.routeWebSocket(
    (url) => url.pathname === path,
    (socket) => {
      socket.onMessage((message) => {
        messages.push(v.parse(automationMessageTextSchema, String(message)))
      })
      connected.resolve(socket)
    }
  )

  const module = await pageModule<typeof BridgeModule>(page, '/src/app/automation/bridge/server.ts')
  const bridge = await module.evaluateHandle(({ connectAutomation }, path) => {
    const url = new URL(path, location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const store = () => {
      const current = window.openPencil?.getStore?.()
      if (!current) throw new Error('Editor missing')
      return current
    }
    return connectAutomation(store, 'test-token', url.href)
  }, path)
  await module.dispose()
  const socket = await connected.promise
  await expect.poll(() => messages.some((message) => message.type === 'register')).toBe(true)

  return {
    open(id: string, path: string) {
      socket.send(JSON.stringify({ type: 'request', id, command: 'open_document', args: { path } }))
    },
    cancel(id: string) {
      socket.send(JSON.stringify({ type: 'cancel', id }))
    },
    async reply(id: string) {
      const response = () =>
        messages.find((message) => message.type === 'response' && message.id === id)
      await expect.poll(response).toBeDefined()
      return expectDefined(response(), id)
    },
    async dispose() {
      await bridge.evaluate((control) => control.disconnect())
      await bridge.dispose()
    }
  }
}

/** Keep the requested file's in-browser read pending past transport delivery. */
export function holdFileBytes(page: Page, name: string) {
  return page.evaluateHandle((name) => {
    const ready = Promise.withResolvers<true>()
    const started = Promise.withResolvers<true>()
    const original = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = function () {
      if (!(this instanceof File) || this.name !== name) return original.call(this)
      Blob.prototype.arrayBuffer = original
      started.resolve(true)
      return ready.promise.then(() => original.call(this))
    }
    return {
      started: started.promise,
      dispose() {
        Blob.prototype.arrayBuffer = original
        ready.resolve(true)
      }
    }
  }, name)
}

/** Hold presentation after the imported graph has reached the active tab. */
export function holdImportedPageFrame(page: Page, name: string) {
  return page.evaluateHandle((name) => {
    const activeStore = () => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor missing')
      return store
    }
    const originalFrame = window.requestAnimationFrame
    const originalCancel = window.cancelAnimationFrame
    const callbacks = new Map<number, FrameRequestCallback>()
    const waiting = Promise.withResolvers<true>()
    let nextId = -1
    window.requestAnimationFrame = (callback) => {
      if (window.openPencil?.getStore?.().graph.getPages()[0]?.name !== name) {
        return originalFrame.call(window, callback)
      }
      const id = nextId--
      callbacks.set(id, callback)
      waiting.resolve(true)
      return id
    }
    window.cancelAnimationFrame = (id) => {
      if (id < 0) callbacks.delete(id)
      else originalCancel.call(window, id)
    }
    return {
      waiting: waiting.promise,
      addCollection(name: string) {
        const store = activeStore()
        store.recordEdit({ label: 'Add collection' }, () => store.graph.createCollection(name))
      },
      collectionNames() {
        return [...activeStore().graph.variableCollections.values()].map(({ name }) => name)
      },
      release() {
        window.requestAnimationFrame = originalFrame
        window.cancelAnimationFrame = originalCancel
        for (const callback of callbacks.values()) originalFrame.call(window, callback)
        callbacks.clear()
      }
    }
  }, name)
}
