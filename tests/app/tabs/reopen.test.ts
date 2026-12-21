import { afterEach, expect, test } from 'bun:test'

import { nextTick, ref } from 'vue'

import { closeTab, createTab, getTabsSnapshot } from '@/app/tabs'
import { followOpenDocumentFiles, openDocumentFiles } from '@/app/tabs/reopen'

import { useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

afterEach(async () => {
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
})

test('the open documents with a file are listed in tab order', () => {
  const first = createTab()
  createTab()
  const third = createTab()
  first.store.setDocumentSource('a.fig', 'fig', undefined, '/work/a.fig', null)
  third.store.setDocumentSource('c.fig', 'fig', undefined, '/work/c.fig', null)

  expect(openDocumentFiles()).toEqual(['/work/a.fig', '/work/c.fig'])
})

test('a document imported from another format is listed by the file it came from', () => {
  const imported = createTab()
  imported.store.setDocumentSource('a.sketch', 'sketch', undefined, '/work/a.sketch', null)

  expect(openDocumentFiles()).toEqual(['/work/a.sketch'])
})

test('the desktop hears the open files at once and again only when they change', async () => {
  const files = ref(['/work/a.fig'])
  const told: string[][] = []
  const stop = followOpenDocumentFiles(
    () => [...files.value],
    async (paths) => {
      told.push(paths)
    }
  )

  files.value = ['/work/a.fig']
  await nextTick()
  files.value = ['/work/a.fig', '/work/b.fig']
  await nextTick()
  files.value = []
  await nextTick()
  stop()
  files.value = ['/work/c.fig']
  await nextTick()

  expect(told).toEqual([['/work/a.fig'], ['/work/a.fig', '/work/b.fig'], []])
})

test('a desktop that cannot be told leaves the editor working and is told again', async () => {
  const files = ref(['/work/a.fig'])
  const told: string[][] = []
  const stop = followOpenDocumentFiles(
    () => [...files.value],
    async (paths) => {
      told.push(paths)
      if (told.length === 1) throw new Error('no desktop')
    }
  )
  await nextTick()
  files.value = ['/work/a.fig', '/work/b.fig']
  await nextTick()
  stop()

  expect(told).toEqual([['/work/a.fig'], ['/work/a.fig', '/work/b.fig']])
})
