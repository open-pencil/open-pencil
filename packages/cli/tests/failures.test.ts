import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCLI } from '#cli-tests/helpers/run'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { firstPageId, makeSceneGraph } from '@open-pencil/test-support/scene'

setDefaultTimeout(30_000)

test('a command that fails prints one line and exits with status 1, without a stack trace', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-failures-'))
  const figPath = join(dir, 'card.fig')
  const graph = makeSceneGraph('Page')
  graph.createNode('FRAME', firstPageId(graph), { name: 'Card', width: 120, height: 80 })
  const written = await new IORegistry(BUILTIN_IO_FORMATS).writeDocument('fig', graph)
  await Bun.write(figPath, written.data as Uint8Array)

  // Lottie exports one layer, so a whole page is refused by the format, not by the command.
  const { stderr, exitCode } = await runCLI(['export', figPath, '-f', 'lottie'])

  expect(exitCode).toBe(1)
  expect(stderr.split('\n')).toEqual([
    expect.stringContaining('Lottie exports one layer at a time')
  ])
})

test('a usage error still shows the usage', async () => {
  const { stderr, exitCode } = await runCLI(['convert'])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('Missing required positional argument: FILE')
})
