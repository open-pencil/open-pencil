import { expect, spyOn, test } from 'bun:test'

import { watch } from 'vue'

import { IORegistry } from '@open-pencil/core/io'
import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { untilAborted } from '@open-pencil/std/timing'

import {
  createHomeTab,
  createTab,
  getActiveStore,
  getTabsSnapshot,
  openFileInNewTab
} from '@/app/tabs'
import { activeTabId } from '@/app/tabs/state'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

test.each(['joiner', 'owner'] as const)(
  'cancels the %s of a shared open without cancelling the other caller',
  async (cancelledCaller) => {
    const started = Promise.withResolvers<undefined>()
    const pendingRead = Promise.withResolvers<SceneGraph>()
    const read = spyOn(figModule, 'readFigFile').mockImplementation((_file, options) => {
      started.resolve(undefined)
      return options?.signal
        ? untilAborted(pendingRead.promise, options.signal)
        : pendingRead.promise
    })
    createTab()
    const file = new File([], `shared-${cancelledCaller}.fig`)
    const path = `/tmp/${file.name}`
    const controller = new AbortController()
    const first = openFileInNewTab(file, {
      path,
      signal: cancelledCaller === 'owner' ? controller.signal : undefined
    })
    await started.promise
    const openingTabId = activeTabId.value
    createTab()
    const joined = Promise.withResolvers<undefined>()
    const stop = watch(activeTabId, (id) => {
      if (id === openingTabId) joined.resolve(undefined)
    })
    const second = openFileInNewTab(file, {
      path,
      signal: cancelledCaller === 'joiner' ? controller.signal : undefined
    })
    const cancelled = cancelledCaller === 'owner' ? first : second
    const remaining = cancelledCaller === 'owner' ? second : first
    void cancelled.catch(() => undefined)
    void remaining.catch(() => undefined)

    try {
      await joined.promise
      controller.abort(new Error('Caller cancelled'))
      await expect(cancelled).rejects.toThrow('Caller cancelled')
    } finally {
      stop()
      pendingRead.resolve(new SceneGraph())
      await settle(remaining)
    }
    expect(getActiveStore().getSourceIdentity().path).toBe(path)
    expect(read).toHaveBeenCalledTimes(1)
  }
)

test('cancels a caller while a non-FIG decoder is waiting for an asset', async () => {
  const reading = Promise.withResolvers<Awaited<ReturnType<IORegistry['readDocument']>>>()
  const started = Promise.withResolvers<true>()
  const read = spyOn(IORegistry.prototype, 'readDocument').mockImplementationOnce(() => {
    started.resolve(true)
    return reading.promise
  })
  const home = createHomeTab()
  const count = getTabsSnapshot().length
  const controller = new AbortController()
  const file = new File(['{}'], 'reading-asset.pen')
  const path = '/tmp/reading-asset.pen'
  const opened = openFileInNewTab(file, { path, signal: controller.signal })
  void opened.catch(() => undefined)
  try {
    await started.promise
    controller.abort()
    await expect(opened).rejects.toHaveProperty('name', 'AbortError')
    expect(getTabsSnapshot()).toHaveLength(count)
    expect(getActiveStore()).toBe(home.store)
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    reading.reject(new Error('Held asset read finished after cancellation'))
    await settle(opened).catch(() => undefined)
  }
})
