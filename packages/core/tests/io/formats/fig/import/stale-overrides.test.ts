import { afterEach, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { isRecord } from '@open-pencil/std/records'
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

type SavedRecord = ReturnType<typeof parseFigBuffer>['nodeChanges'][number]

interface RecordSummary {
  parentId: string
  deleted: boolean
}

function recordId(guid: SavedRecord['guid']): string {
  return guid ? guidToString(guid) : ''
}

/** Where each record sits and whether it was deleted, without holding the records themselves. */
function summarizeRecords(bytes: ArrayBuffer): Map<string, RecordSummary> {
  return new Map(
    parseFigBuffer(bytes).nodeChanges.map((record) => [
      recordId(record.guid),
      {
        parentId: recordId(record.parentIndex?.guid),
        deleted:
          (record.ancestorPathBeforeDeletion?.length ?? 0) > 0 || record.isSoftDeleted === true
      }
    ])
  )
}

/** Whether a record or a layer it sits in was deleted. */
function sitsInDeleted(records: ReadonlyMap<string, RecordSummary>, id: string): boolean {
  for (let record = records.get(id); record; record = records.get(record.parentId))
    if (record.deleted) return true
  return false
}

/** The IDs in `ids` that `value` names anywhere. */
function namedIds(value: unknown, ids: ReadonlySet<string>, found = new Set<string>()) {
  if (!isRecord(value) && !Array.isArray(value)) return found
  if (ArrayBuffer.isView(value)) return found
  if (isRecord(value) && typeof value.sessionID === 'number' && typeof value.localID === 'number') {
    const id = `${value.sessionID}:${value.localID}`
    if (ids.has(id)) found.add(id)
    return found
  }
  for (const child of Object.values(value)) namedIds(child, ids, found)
  return found
}

// The Internal Only Canvas keeps deleted components, some holding instances of components the
// file lacks. A whole save leaves out the deleted ones no instance uses, as Figma's does.
// Each step keeps only what the next one checks, so one full graph is alive at a time.
async function exportEditedDocument(): Promise<{ bytes: Uint8Array; orphanCount: number }> {
  await initCodec()
  const reader = openReaderSession(readFixtureArrayBuffer('material3.fig'), 'first-page')
  const page = reader.graph.getPages()[0]
  reader.graph.updateNode(page.id, { name: 'Edited page' })
  registerReaderSession(readFixtureArrayBuffer('material3.fig'), reader.session, reader.diagnostics)
  const bytes = await exportFigFile(reader.graph)
  const orphans = readerDiagnostics(reader.graph).filter((entry) => entry.kind === 'component')
  return { bytes, orphanCount: orphans.length }
}

async function reopenedPageNames(bytes: Uint8Array): Promise<string[]> {
  const reopened = await parseFigFile(bytes.slice().buffer as ArrayBuffer)
  return reopened.getPages().map((node) => node.name)
}

test.if(runsHeavyTests)(
  'an edited document with instances of deleted components exports and reopens',
  async () => {
    const { bytes, orphanCount } = await exportEditedDocument()
    expect(orphanCount).toBeGreaterThan(0)
    Bun.gc(true)
    expect(await reopenedPageNames(bytes)).toContain('Edited page')
    Bun.gc(true)

    const original = summarizeRecords(readFixtureArrayBuffer('material3.fig'))
    Bun.gc(true)
    const saved = parseFigBuffer(bytes.slice().buffer as ArrayBuffer).nodeChanges
    const savedIds = new Set(saved.map((record) => recordId(record.guid)))
    const leftOut = new Set([...original.keys()].filter((id) => !savedIds.has(id)))
    expect([...leftOut].filter((id) => !sitsInDeleted(original, id))).toEqual([])
    expect([...namedIds(saved, leftOut)]).toEqual([])
  },
  HEAVY_TEST_TIMEOUT_MS * 4
)
