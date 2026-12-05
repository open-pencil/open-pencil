import { expect, spyOn, test } from 'bun:test'

import { watch } from 'vue'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createTab, getActiveStore, openFileInNewTab } from '@/app/tabs'
import { activeTabId } from '@/app/tabs/state'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

test('cancels a caller joining a pending open without cancelling the owner', async () => {
  const started = Promise.withResolvers<undefined>()
  const pendingRead = Promise.withResolvers<SceneGraph>()
  const read = spyOn(figModule, 'readFigFile').mockImplementation(() => {
    started.resolve(undefined)
    return pendingRead.promise
  })
  createTab()
  const file = new File([], 'shared-open.fig')
  const path = '/tmp/shared-open.fig'
  const first = openFileInNewTab(file, { path })
  await started.promise
  const openingTabId = activeTabId.value
  createTab()
  const joined = Promise.withResolvers<undefined>()
  const stop = watch(activeTabId, (id) => {
    if (id === openingTabId) joined.resolve(undefined)
  })
  const controller = new AbortController()
  const second = openFileInNewTab(file, { path, signal: controller.signal })

  try {
    await joined.promise
    controller.abort(new Error('Join cancelled'))
    await expect(second).rejects.toThrow('Join cancelled')
  } finally {
    stop()
    pendingRead.resolve(new SceneGraph())
    await settle(first)
  }
  expect(getActiveStore().getSourceIdentity().path).toBe(path)
  expect(read).toHaveBeenCalledTimes(1)
})
