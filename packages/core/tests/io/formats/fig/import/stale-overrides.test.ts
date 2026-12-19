import { afterEach, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { HEAVY_TEST_TIMEOUT_MS, runsHeavyTests } from '@open-pencil/test-support/heavy'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'

import { readerDiagnostics, registerReaderSession } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

// Each full material3.fig graph takes gigabytes, and the collector does not run on its own
// between steps, so release them explicitly.
afterEach(() => {
  Bun.gc(true)
})

// material3.fig retains overrides on 58114:20598 that address 57994:10133, a node the
// archive no longer contains. Figma keeps such records; opening the file must not.
test.if(runsHeavyTests)(
  'opening a file skips overrides against deleted nodes and reports them',
  () => {
    const reader = openReaderSession(readFixtureArrayBuffer('material3.fig'), 'all')
    const stale = reader.diagnostics.filter(
      (entry) =>
        (entry.kind === 'property' || entry.kind === 'assignment') &&
        entry.diagnostic.ownerId === '58114:20598' &&
        entry.diagnostic.reason === 'missing-target'
    )
    expect(stale.length).toBeGreaterThan(0)
    expect(reader.graph.getPages().length).toBeGreaterThan(1)
  },
  HEAVY_TEST_TIMEOUT_MS
)

// The Internal Only Canvas keeps components Figma deleted, some holding instances of components
// deleted before them. No instance uses those, so a save leaves them out with what they hold, as
// Figma's does (#2527), and every instance it writes still names a component the file holds.
// Each step keeps only what the next one checks, so one full graph is alive at a time.
async function exportEditedDocument(): Promise<{ bytes: Uint8Array; orphanIds: Set<string> }> {
  await initCodec()
  const reader = openReaderSession(readFixtureArrayBuffer('material3.fig'), 'first-page')
  const page = reader.graph.getPages()[0]
  reader.graph.updateNode(page.id, { name: 'Edited page' })
  registerReaderSession(readFixtureArrayBuffer('material3.fig'), reader.session, reader.diagnostics)
  const bytes = await exportFigFile(reader.graph)
  const orphanIds = new Set(
    readerDiagnostics(reader.graph).flatMap((entry) =>
      entry.kind === 'component' ? [entry.diagnostic.ownerId] : []
    )
  )
  return { bytes, orphanIds }
}

async function reopenedPageNames(bytes: Uint8Array): Promise<string[]> {
  const reopened = await parseFigFile(bytes.slice().buffer as ArrayBuffer)
  return reopened.getPages().map((node) => node.name)
}

/** The orphans the written file still holds, and its instances that name no component it holds. */
function writtenInstances(bytes: Uint8Array, orphanIds: ReadonlySet<string>) {
  const { nodeChanges } = parseFigBuffer(bytes.slice().buffer as ArrayBuffer)
  const written = new Set(
    nodeChanges.flatMap((node) => (node.guid ? [guidToString(node.guid)] : []))
  )
  const dangling = nodeChanges.filter((node) => {
    const component = node.symbolData?.symbolID
    return node.type === 'INSTANCE' && (!component || !written.has(guidToString(component)))
  })
  return { orphans: [...orphanIds].filter((id) => written.has(id)), dangling: dangling.length }
}

test.if(runsHeavyTests)(
  'an edited document with instances of deleted components exports and reopens',
  async () => {
    const { bytes, orphanIds } = await exportEditedDocument()
    expect(orphanIds.size).toBeGreaterThan(0)
    Bun.gc(true)
    expect(await reopenedPageNames(bytes)).toContain('Edited page')
    Bun.gc(true)
    expect(writtenInstances(bytes, orphanIds)).toEqual({ orphans: [], dangling: 0 })
  },
  HEAVY_TEST_TIMEOUT_MS * 4
)
