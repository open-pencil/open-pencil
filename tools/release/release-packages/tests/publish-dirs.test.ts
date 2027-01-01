import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  discoverPublishPackages,
  npmPackFileList,
  preparePublishDirectories,
  publishPackageJSON
} from '#release/publish-dirs'

async function fixtureRoot({
  rootLicense = true,
  license
}: { rootLicense?: boolean; license?: string } = {}) {
  const root = join(tmpdir(), `open-pencil-release-packages-${crypto.randomUUID()}`)
  await mkdir(join(root, 'packages/example/dist'), { recursive: true })
  await writeFile(join(root, 'packages/example/dist/index.js'), 'export {}\n')
  await writeFile(join(root, 'packages/example/README.md'), '# Example\n')
  if (rootLicense) await writeFile(join(root, 'LICENSE'), 'root license\n')
  await writeFile(join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/example'] }))
  await writeFile(
    join(root, 'packages/example/package.json'),
    JSON.stringify(
      {
        name: '@open-pencil/example',
        version: '1.0.0',
        ...(license ? { license } : {}),
        files: ['dist', 'README.md'],
        scripts: { build: 'tsdown' },
        dependencies: { '@open-pencil/core': 'workspace:*', zod: '^4.0.0' },
        exports: {
          '.': { bun: './dist/index.js', import: './dist/index.js' }
        },
        devDependencies: { typescript: '^5.0.0' },
        main: './dist/index.js',
        types: './dist/index.d.ts',
        publishConfig: { access: 'public' }
      },
      null,
      2
    )
  )
  return root
}

describe('publishPackageJSON', () => {
  test('names workspace packages with a caret range, and a pre-release’s exactly', () => {
    const source = {
      name: '@open-pencil/mcp',
      version: '0',
      dependencies: { '@open-pencil/core': 'workspace:*', zod: '^4.0.0' }
    }
    expect(publishPackageJSON(source, '0.19.0').dependencies).toEqual({
      '@open-pencil/core': '^0.19.0',
      zod: '^4.0.0'
    })
    expect(publishPackageJSON(source, '0.19.0-beta.2').dependencies).toEqual({
      '@open-pencil/core': '0.19.0-beta.2',
      zod: '^4.0.0'
    })
    expect(publishPackageJSON(source, '0.19.0-nightly.20261214').dependencies).toEqual({
      '@open-pencil/core': '0.19.0-nightly.20261214',
      zod: '^4.0.0'
    })
  })

  test('names the compiled programs exactly, as each is the whole CLI at its version', () => {
    const source = {
      name: '@open-pencil/cli',
      version: '0',
      dependencies: { '@open-pencil/core': 'workspace:*' },
      optionalDependencies: { '@open-pencil/cli-linux-x64': 'workspace:*' }
    }
    const published = publishPackageJSON(source, '0.19.0')
    expect(published.dependencies).toEqual({ '@open-pencil/core': '^0.19.0' })
    expect(published.optionalDependencies).toEqual({ '@open-pencil/cli-linux-x64': '0.19.0' })
  })

  test('rejects conflicting publication settings', () => {
    const conflicts: Array<Record<string, string | boolean>> = [
      { access: 'restricted' },
      { provenance: false },
      { registry: 'https://other.invalid/' }
    ]
    for (const publishConfig of conflicts) {
      expect(() =>
        publishPackageJSON({ name: 'fixture', version: '1.0.0', publishConfig }, '1.0.0')
      ).toThrow('conflicts with the public npm release policy')
    }
  })

  test('rejects resolution rewrites even when injected through publishConfig', () => {
    expect(() =>
      publishPackageJSON(
        {
          name: '@fixture/example',
          version: '1.0.0',
          exports: { '.': './dist/index.js' },
          publishConfig: { exports: { '.': './missing.js' } }
        },
        '1.0.0'
      )
    ).toThrow('publishConfig must not rewrite exports')
  })

  test('rewrites workspace dependencies without changing runtime exports', () => {
    const exports = { '.': { bun: './dist/index.js', import: './dist/index.js' } }
    const json = publishPackageJSON(
      {
        name: '@open-pencil/example',
        version: '1.0.0',
        scripts: { build: 'tsdown' },
        dependencies: { '@open-pencil/core': 'workspace:*', zod: '^4.0.0' },
        exports,
        devDependencies: { typescript: '^5.0.0' },
        main: './dist/index.js',
        publishConfig: { access: 'public' }
      },
      '0.13.2'
    )

    expect(json).toEqual({
      name: '@open-pencil/example',
      version: '1.0.0',
      dependencies: { '@open-pencil/core': '^0.13.2', zod: '^4.0.0' },
      exports,
      main: './dist/index.js'
    })
  })
})

describe('discoverPublishPackages', () => {
  test('derives release contents from public workspace manifests', async () => {
    const root = await fixtureRoot()
    expect(await discoverPublishPackages(root)).toEqual([{ directory: 'packages/example' }])
  })
})

describe('preparePublishDirectories', () => {
  // This integration test starts npm; cold CI startup can exceed Bun's five-second default.
  test('copies declared artifacts and writes transformed package metadata', async () => {
    const root = await fixtureRoot()
    const outRoot = join(root, '.publish')

    await preparePublishDirectories({
      coreVersion: '0.13.2',
      outRoot,
      packages: await discoverPublishPackages(root),
      root
    })

    expect(await readFile(join(outRoot, 'example/dist/index.js'), 'utf8')).toBe('export {}\n')
    expect(await readFile(join(outRoot, 'example/LICENSE'), 'utf8')).toBe('root license\n')
    expect(await readFile(join(outRoot, 'example/README.md'), 'utf8')).toBe('# Example\n')
    expect(JSON.parse(await readFile(join(outRoot, 'example/package.json'), 'utf8'))).toEqual({
      name: '@open-pencil/example',
      version: '1.0.0',
      files: ['dist', 'README.md'],
      dependencies: { '@open-pencil/core': '^0.13.2', zod: '^4.0.0' },
      exports: { '.': { bun: './dist/index.js', import: './dist/index.js' } },
      main: './dist/index.js',
      types: './dist/index.d.ts'
    })
  }, 30_000)

  test.each(['Apache-2.0 AND MIT', '(mit AND Apache-2.0)', 'Apache-2.0 OR MIT+'])(
    'ships the repository’s MIT text beside a package’s own license when it is MIT in part: %s',
    async (license) => {
      const root = await fixtureRoot({ license })
      await writeFile(join(root, 'packages/example/LICENSE'), 'apache license\n')
      const outRoot = join(root, '.publish')

      await preparePublishDirectories({
        coreVersion: '0.13.2',
        outRoot,
        packages: await discoverPublishPackages(root),
        root
      })

      expect(await readFile(join(outRoot, 'example/LICENSE'), 'utf8')).toBe('apache license\n')
      expect(await readFile(join(outRoot, 'example/LICENSE-MIT'), 'utf8')).toBe('root license\n')
      // Packed from the prepared directory, as releases are, both license texts ship.
      expect(await npmPackFileList(join(outRoot, 'example'))).toEqual(
        expect.arrayContaining(['LICENSE', 'LICENSE-MIT'])
      )
    },
    30_000
  )

  test('ships no MIT text beside a license that only resembles it, such as MIT-0', async () => {
    const root = await fixtureRoot({ license: 'MIT-0' })
    await writeFile(join(root, 'packages/example/LICENSE'), 'mit-0 license\n')
    const outRoot = join(root, '.publish')

    await preparePublishDirectories({
      coreVersion: '0.13.2',
      outRoot,
      packages: await discoverPublishPackages(root),
      root
    })

    expect(existsSync(join(outRoot, 'example/LICENSE-MIT'))).toBe(false)
  }, 30_000)

  test('refuses to prepare a package without any license text before packing', async () => {
    const root = await fixtureRoot({ rootLicense: false })

    await expect(
      preparePublishDirectories({
        coreVersion: '0.13.2',
        outRoot: join(root, '.publish'),
        packages: await discoverPublishPackages(root),
        root
      })
    ).rejects.toThrow('no LICENSE in the package or the repository root')
  })
})
