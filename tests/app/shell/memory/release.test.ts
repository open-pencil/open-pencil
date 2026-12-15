import { expect, test } from 'bun:test'

import { endRun, recordRunBaseline, runBaseline, startRun } from '@/app/ai/reply/run'
import { createEditorStore } from '@/app/editor/session/create'
import { releaseRebuildableMemory } from '@/app/shell/memory/release'

test('a finished reply’s page copies go when memory is short, a running reply keeps its own', () => {
  const finished = createEditorStore()
  const running = createEditorStore()
  for (const store of [finished, running]) {
    const run = startRun(store, 10)
    recordRunBaseline(run, store.snapshotPage(store.state.currentPageId))
  }
  endRun(finished)

  releaseRebuildableMemory([finished, running])

  expect(runBaseline(finished, finished.state.currentPageId)).toBeNull()
  expect(runBaseline(running, running.state.currentPageId)).not.toBeNull()
  finished.dispose()
  running.dispose()
})
