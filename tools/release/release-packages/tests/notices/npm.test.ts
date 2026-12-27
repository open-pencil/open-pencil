import { describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { installedPackageEntry } from '#release/notices/npm'

describe('installed package notices', () => {
  test('read a license folder beside a license file, in name order', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'notices-npm-'))
    await mkdir(join(directory, 'LICENSES'))
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({ name: 'dual', version: '1.0.0', license: 'MIT AND Apache-2.0' })
    )
    await writeFile(join(directory, 'LICENSE'), 'MIT License\n')
    await writeFile(join(directory, 'LICENSES', 'Apache-2.0.txt'), 'Apache License\n')
    await writeFile(join(directory, 'NOTICE'), 'Notice\n')

    expect(installedPackageEntry(directory)).toEqual({
      name: 'dual',
      version: '1.0.0',
      license: 'MIT AND Apache-2.0',
      licenseText: 'MIT License\n\nApache License',
      noticeText: 'Notice'
    })
  })
})
