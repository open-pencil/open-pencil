import { expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CLI_PROGRAMS_FOLDER,
  cliPlatforms,
  declaredPlatforms,
  programPackage,
  selectPlatforms
} from '#release/cli-binary/catalog'
import { desktopBuilds } from '#release/native/catalog'
import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

test('the CLI ships on every desktop platform, and on musl', () => {
  const desktop = desktopBuilds.map(({ label }) => label.replace('macos', 'darwin'))
  expect(cliPlatforms.map(({ name }) => name).sort()).toEqual([...desktop, 'linux-x64-musl'].sort())
})

test('platforms are picked by name', () => {
  expect(selectPlatforms('linux-x64,linux-x64-musl').map(({ target }) => target)).toEqual([
    'bun-linux-x64',
    'bun-linux-x64-musl'
  ])
  expect(selectPlatforms('containers').map(({ name }) => name)).toEqual([
    'linux-x64',
    'linux-x64-musl'
  ])
  expect(selectPlatforms('runners')).toHaveLength(cliPlatforms.length - 2)
  expect(() => selectPlatforms('plan9')).toThrow('Unknown CLI platform "plan9"')
})

test('a workspace declares the platforms it has packages for, and a tag from before them none', async () => {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  expect(declaredPlatforms(root)).toEqual(cliPlatforms)
  const before = await mkdtemp(join(tmpdir(), 'cli-programs-before-'))
  try {
    expect(declaredPlatforms(before)).toEqual([])
  } finally {
    await rm(before, { recursive: true, force: true })
  }
})

const systemManifestSchema = v.object({
  name: v.string(),
  os: v.array(v.string()),
  cpu: v.array(v.string()),
  libc: v.optional(v.array(v.string())),
  files: v.array(v.string())
})

test("each platform's package installs only on the system its program is compiled for", async () => {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  for (const platform of cliPlatforms) {
    const text = await readFile(
      join(root, CLI_PROGRAMS_FOLDER, platform.name, 'package.json'),
      'utf8'
    )
    const manifest = v.parse(v.pipe(v.string(), v.parseJson(), systemManifestSchema), text)
    const [, os = '', cpu = '', libc] = platform.target.split('-')
    expect({ platform: platform.name, ...manifest }).toEqual({
      platform: platform.name,
      name: programPackage(platform),
      os: [os === 'windows' ? 'win32' : os],
      cpu: [cpu],
      ...(os === 'linux' ? { libc: [libc ?? 'glibc'] } : {}),
      files: ['dist']
    })
  }
})
