import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCLI } from '#cli-tests/helpers/run'
import * as v from 'valibot'

setDefaultTimeout(60_000)

const describedSchema = v.object({
  publishes: v.nullable(
    v.object({ libraryId: v.string(), revisionId: v.string(), assets: v.array(v.string()) })
  ),
  uses: v.array(v.unknown())
})

async function libraryFile() {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-libraries-cli-'))
  const authored = join(dir, 'library.pen')
  const file = join(dir, 'library.fig')
  await Bun.write(
    authored,
    JSON.stringify({
      version: '2.21',
      children: [{ id: 'button', type: 'frame', name: 'Primary Button', reusable: true }]
    })
  )
  expect((await runCLI(['convert', authored, '-o', file])).exitCode).toBe(0)
  return { dir, file }
}

async function describeFile(file: string) {
  const listed = await runCLI(['libraries', 'list', file, '--json'])
  expect(listed.exitCode).toBe(0)
  return v.parse(v.pipe(v.string(), v.parseJson(), describedSchema), listed.stdout)
}

describe('libraries CLI', () => {
  test('publishes a .fig file as a library into the file itself, each version following the last', async () => {
    const { file } = await libraryFile()
    expect((await describeFile(file)).publishes).toBeNull()

    const publish = () => runCLI(['libraries', 'publish', file, '--id', 'ds', '--name', 'DS'])
    const first = await publish()
    expect(first.exitCode).toBe(0)
    const published = (await describeFile(file)).publishes
    expect(published?.libraryId).toBe('ds')
    expect(published?.assets).toContain('Primary Button')

    const second = await publish()
    expect(second.exitCode).toBe(0)
    const next = (await describeFile(file)).publishes
    expect(next?.libraryId).toBe('ds')
    expect(next?.revisionId).not.toBe(published?.revisionId)
  })

  test('publishes only into a .fig file', async () => {
    const { dir } = await libraryFile()
    const authored = join(dir, 'library.pen')
    const before = await Bun.file(authored).text()
    const result = await runCLI(['libraries', 'publish', authored, '--id', 'ds', '--name', 'DS'])
    expect(result.exitCode).not.toBe(0)
    expect(await Bun.file(authored).text()).toBe(before)
  })
})
