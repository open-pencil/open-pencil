import { onTestFinished } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A new empty folder for the running test, named after `name` and removed when it finishes. */
export async function temporaryFolder(name: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), `open-pencil-${name}-`))
  onTestFinished(() => rm(folder, { recursive: true, force: true }))
  return folder
}
