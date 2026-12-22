import { describe, expect, test } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { WorkspacePackage } from '#package-artifacts/manifest/types'
import {
  discoverPublicPackages,
  groupPackagesByDependencyLevel,
  orderPackagesByDependencies,
  packagesWithDependencies,
  readPublicPackages
} from '#package-artifacts/workspace/catalog'

function pkg(name: string, dependencies: Record<string, string> = {}): WorkspacePackage {
  return { directory: `packages/${name}`, manifest: { name, version: '1.0.0', dependencies } }
}

test('finds the public packages of manifests read from anywhere, such as a commit', async () => {
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ workspaces: ['packages/mcp', 'packages/internal'] }),
    'packages/mcp/package.json': JSON.stringify({ name: '@open-pencil/mcp', version: '1.0.0' }),
    'packages/internal/package.json': JSON.stringify({ private: true })
  }
  const read = async (path: string) => files[path] ?? ''
  expect(await readPublicPackages(read)).toEqual([
    { directory: 'packages/mcp', manifest: { name: '@open-pencil/mcp', version: '1.0.0' } }
  ])
})

describe('discoverPublicPackages', () => {
  test('discovers public workspaces and excludes private tooling', async () => {
    const root = join(tmpdir(), `open-pencil-package-catalog-${crypto.randomUUID()}`)
    await mkdir(join(root, 'packages/public'), { recursive: true })
    await mkdir(join(root, 'tools/private'), { recursive: true })
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ workspaces: ['packages/public', 'tools/private'] })
    )
    await writeFile(
      join(root, 'packages/public/package.json'),
      JSON.stringify({ name: '@fixture/public', version: '1.0.0' })
    )
    await writeFile(
      join(root, 'tools/private/package.json'),
      JSON.stringify({ name: '@fixture/private', version: '1.0.0', private: true })
    )

    expect(await discoverPublicPackages(root)).toEqual([
      {
        directory: 'packages/public',
        manifest: { name: '@fixture/public', version: '1.0.0' }
      }
    ])
  })
})

describe('orderPackagesByDependencies', () => {
  test('orders internal dependencies before their consumers', () => {
    const ordered = orderPackagesByDependencies([
      pkg('app', { library: 'workspace:*' }),
      pkg('library')
    ])
    expect(ordered.map(({ manifest }) => manifest.name)).toEqual(['library', 'app'])
  })

  test('orders a diamond dependency graph once and stably', () => {
    const ordered = orderPackagesByDependencies([
      pkg('app', { left: 'workspace:*', right: 'workspace:*' }),
      pkg('left', { base: 'workspace:*' }),
      pkg('right', { base: 'workspace:*' }),
      pkg('base')
    ])
    expect(ordered.map(({ manifest }) => manifest.name)).toEqual(['base', 'left', 'right', 'app'])
  })

  test('reports dependency cycles', () => {
    expect(() =>
      orderPackagesByDependencies([
        pkg('one', { two: 'workspace:*' }),
        pkg('two', { one: 'workspace:*' })
      ])
    ).toThrow('Workspace dependency cycle: one -> two -> one')
  })
})

describe('groupPackagesByDependencyLevel', () => {
  test('builds a package after what it needs only to build', () => {
    const levels = groupPackagesByDependencyLevel([
      {
        directory: 'packages/server',
        manifest: { name: 'server', version: '1.0.0', devDependencies: { catalog: 'workspace:*' } }
      },
      pkg('catalog')
    ])
    expect(levels.map((level) => level.map(({ manifest }) => manifest.name))).toEqual([
      ['catalog'],
      ['server']
    ])
  })

  test('puts each package one level after its deepest internal dependency', () => {
    const levels = groupPackagesByDependencyLevel([
      pkg('cli', { app: 'workspace:*', base: 'workspace:*' }),
      pkg('app', { left: 'workspace:*', right: 'workspace:*' }),
      pkg('left', { base: 'workspace:*', external: '^1.0.0' }),
      pkg('right', { base: 'workspace:*' }),
      pkg('base'),
      pkg('standalone')
    ])
    expect(levels.map((level) => level.map(({ manifest }) => manifest.name))).toEqual([
      ['base', 'standalone'],
      ['left', 'right'],
      ['app'],
      ['cli']
    ])
  })
})

describe('packagesWithDependencies', () => {
  const packages = [
    pkg('cli', { app: 'workspace:*' }),
    pkg('app', { left: 'workspace:*', external: '^1.0.0' }),
    pkg('left', { base: 'workspace:*' }),
    pkg('base'),
    pkg('standalone')
  ]

  test('keeps the packages named and what they depend on, in order', () => {
    expect(
      packagesWithDependencies(packages, ['app']).map(({ manifest }) => manifest.name)
    ).toEqual(['app', 'left', 'base'])
  })

  test('refuses a name no package has, so a typo does not build nothing', () => {
    expect(() => packagesWithDependencies(packages, ['ap'])).toThrow('No public workspace package')
  })
})
