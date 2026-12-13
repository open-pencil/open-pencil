import { expect, spyOn, test } from 'bun:test'

import { watch } from 'vue'

import { IORegistry } from '@open-pencil/core/io'
import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { untilAborted, withDeadline } from '@open-pencil/std/timing'

import * as htmlImporter from '@/app/document/io/importer'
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

test('keeps the name a reused tab was given while the open was pending', async () => {
  const started = Promise.withResolvers<undefined>()
  const reading = Promise.withResolvers<SceneGraph>()
  spyOn(figModule, 'readFigFile').mockImplementationOnce((_file, options) => {
    started.resolve(undefined)
    return options?.signal ? untilAborted(reading.promise, options.signal) : reading.promise
  })
  const { store } = createTab()
  const controller = new AbortController()
  const opening = openFileInNewTab(new File([], 'pending-name.fig'), {
    path: '/tmp/pending-name.fig',
    signal: controller.signal
  })
  void opening.catch(() => undefined)
  try {
    await started.promise
    store.renameDocument('My title')
    controller.abort()
    await expect(opening).rejects.toHaveProperty('name', 'AbortError')
    expect(store.state.documentName).toBe('My title')
  } finally {
    reading.resolve(new SceneGraph())
    await settle(opening).catch(() => undefined)
  }
})

test('an open cannot replace a reused tab that was edited during the read', async () => {
  const started = Promise.withResolvers<undefined>()
  const reading = Promise.withResolvers<SceneGraph>()
  spyOn(figModule, 'readFigFile').mockImplementationOnce(() => {
    started.resolve(undefined)
    return reading.promise
  })
  const { store } = createTab()
  const original = store.graph
  const path = '/tmp/pre-install-edit.fig'
  const opening = openFileInNewTab(new File([], 'pre-install-edit.fig'), { path })
  void opening.catch(() => undefined)
  await started.promise
  const id = store.createShape('RECTANGLE', 0, 0, 40, 30)
  reading.resolve(new SceneGraph())
  await expect(settle(opening)).rejects.toHaveProperty('name', 'EditedOpeningTabError')

  expect(getActiveStore()).toBe(store)
  expect(store.graph === original).toBe(true)
  expect(store.graph.getNode(id)?.type).toBe('RECTANGLE')
  expect(store.hasUnsavedChanges()).toBe(true)
  expect(store.getSourceIdentity().path).toBeNull()
})

test('a failed open keeps the tab it created when that tab was edited', async () => {
  const started = Promise.withResolvers<undefined>()
  const reading = Promise.withResolvers<SceneGraph>()
  spyOn(figModule, 'readFigFile').mockImplementationOnce(() => {
    started.resolve(undefined)
    return reading.promise
  })
  createHomeTab()
  const opening = openFileInNewTab(new File([], 'failed-edited.fig'), {
    path: '/tmp/failed-edited.fig'
  })
  void opening.catch(() => undefined)
  await started.promise
  const store = getActiveStore()
  const id = store.createShape('RECTANGLE', 0, 0, 40, 30)
  reading.reject(new Error('Broken archive'))
  await expect(settle(opening)).rejects.toThrow()

  expect(getTabsSnapshot().some((tab) => tab.store === store)).toBe(true)
  expect(store.graph.getNode(id)?.type).toBe('RECTANGLE')
  expect(store.hasUnsavedChanges()).toBe(true)
})

test('cancels an HTML open waiting for its importer to load', async () => {
  const started = Promise.withResolvers<undefined>()
  const loading = Promise.withResolvers<Awaited<ReturnType<typeof htmlImporter.loadHTMLImporter>>>()
  spyOn(htmlImporter, 'loadHTMLImporter').mockImplementationOnce(() => {
    started.resolve(undefined)
    return loading.promise
  })
  const home = createHomeTab()
  const count = getTabsSnapshot().length
  const controller = new AbortController()
  const opening = openFileInNewTab(new File(['<p>Example</p>'], 'held-importer.html'), {
    path: '/tmp/held-importer.html',
    signal: controller.signal
  })
  void opening.catch(() => undefined)
  try {
    await started.promise
    controller.abort()
    await expect(withDeadline(1_500, () => opening)).rejects.toHaveProperty('name', 'AbortError')
    expect(getTabsSnapshot()).toHaveLength(count)
    expect(getActiveStore()).toBe(home.store)
  } finally {
    loading.reject(new Error('The held importer settled'))
    await settle(opening).catch(() => undefined)
  }
})

test('retrying a file while its cancelled tab closes does not block a different open', async () => {
  const started = Promise.withResolvers<undefined>()
  const reading = Promise.withResolvers<SceneGraph>()
  spyOn(figModule, 'readFigFile')
    .mockImplementation(async () => new SceneGraph())
    .mockImplementationOnce((_file, options) => {
      started.resolve(undefined)
      return options?.signal ? untilAborted(reading.promise, options.signal) : reading.promise
    })
  const home = createHomeTab()
  const controller = new AbortController()
  const file = new File([], 'closing-first.fig')
  const path = '/tmp/closing-first.fig'
  const opening = openFileInNewTab(file, { path, signal: controller.signal })
  void opening.catch(() => undefined)
  await started.promise
  const releasing = Promise.withResolvers<undefined>()
  const releaseStarted = Promise.withResolvers<undefined>()
  const closing = getActiveStore()
  spyOn(closing, 'discardRecovery').mockImplementationOnce(() => {
    releaseStarted.resolve(undefined)
    return releasing.promise
  })
  controller.abort()
  await releaseStarted.promise

  const retrySignal = new AbortController()
  const retry = openFileInNewTab(file, { path, signal: retrySignal.signal })
  void retry.catch(() => undefined)
  const otherPath = '/tmp/other-open-while-closing.fig'
  const other = openFileInNewTab(new File([], 'other-open-while-closing.fig'), { path: otherPath })
  void other.catch(() => undefined)
  try {
    expect(activeTabId.value).toBe(home.id)
    expect(getTabsSnapshot().some((tab) => tab.store === closing)).toBe(false)
    const store = await withDeadline(1_500, () => settle(other))
    expect(store.getSourceIdentity().path).toBe(otherPath)
  } finally {
    retrySignal.abort()
    releasing.resolve(undefined)
    reading.resolve(new SceneGraph())
    await Promise.all(
      [opening, retry, settle(other)].map((fileOpen) => fileOpen.catch(() => undefined))
    )
  }
})
