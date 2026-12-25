import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runCLI } from '#cli-tests/helpers/run'

setDefaultTimeout(60_000)

test('says how large a text export is in bytes, not characters', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-export-size-'))
  try {
    const source = join(dir, 'note.pen')
    const output = join(dir, 'note.jsx')
    await Bun.write(
      source,
      JSON.stringify({
        version: '2.21',
        children: [
          {
            id: 'card',
            type: 'frame',
            layout: 'vertical',
            children: [{ id: 'note', type: 'text', content: '設計'.repeat(1024), fontSize: 12 }]
          }
        ]
      })
    )
    const args = [
      'export',
      source,
      '-f',
      'jsx',
      '--node',
      'card',
      '-o',
      output,
      '--font-policy',
      'allow'
    ]
    const { exitCode, stdout } = await runCLI(args)

    expect(exitCode).toBe(0)
    const { size } = await stat(output)
    expect(size).toBeGreaterThan(3 * 2048)
    expect(stdout).toContain(`(${(size / 1024).toFixed(1)} KB)`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
