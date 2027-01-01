import { describe, expect, test } from 'bun:test'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { installedPackageEntry } from '#release/notices/npm'

import { temporaryFolder } from '@open-pencil/test-support/temporary-folder'

describe('installed package notices', () => {
  test('read a license folder beside a license file, in name order', async () => {
    const directory = await temporaryFolder('notices-npm')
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

  test('skip links, so no text comes from outside the package', async () => {
    const outside = await temporaryFolder('notices-outside')
    await writeFile(join(outside, 'secret'), 'Outside\n')
    const directory = await temporaryFolder('notices-npm')
    await writeFile(join(directory, 'package.json'), JSON.stringify({ name: 'linked' }))
    await symlink(join(outside, 'secret'), join(directory, 'LICENSE'))
    await symlink(outside, join(directory, 'LICENSES'))

    expect(installedPackageEntry(directory).licenseText).toBeNull()
  })
})
