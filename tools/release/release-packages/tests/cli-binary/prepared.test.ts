import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { selectPlatforms } from '#release/cli-binary/catalog'
import { assertProgramsPrepared } from '#release/cli-binary/prepared'

const WINDOWS = selectPlatforms('windows-x64')
const PACKAGE = 'packages/cli-programs/windows-x64'

describe('prepared programs', () => {
  test("refuse a platform's package without its program or the program's notices", async () => {
    const prepared = await mkdtemp(join(tmpdir(), 'programs-'))
    const dist = join(prepared, 'windows-x64', 'dist')
    await mkdir(dist, { recursive: true })

    await expect(assertProgramsPrepared(prepared, [PACKAGE], WINDOWS)).rejects.toThrow(
      `${PACKAGE} lacks dist/openpencil.exe`
    )
    await writeFile(join(dist, 'openpencil.exe'), '')
    await expect(assertProgramsPrepared(prepared, [PACKAGE], WINDOWS)).rejects.toThrow(
      `${PACKAGE} lacks dist/THIRD-PARTY-NOTICES.md`
    )
    await writeFile(join(dist, 'THIRD-PARTY-NOTICES.md'), '# Notices')
    await expect(assertProgramsPrepared(prepared, [PACKAGE], WINDOWS)).resolves.toBeUndefined()
  })

  test('skip a package the release does not publish', async () => {
    const prepared = await mkdtemp(join(tmpdir(), 'programs-'))
    await expect(
      assertProgramsPrepared(prepared, ['packages/cli'], WINDOWS)
    ).resolves.toBeUndefined()
  })
})
