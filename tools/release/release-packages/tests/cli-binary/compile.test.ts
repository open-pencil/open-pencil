import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { compileProgram } from '#release/cli-binary/compile'

import { repoPath, workspaceRoot } from '@open-pencil/test-support/paths'

test('a compiled program reads the files its dependencies keep beside themselves', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'openpencil-compile-'))
  const from = (specifier: string, owner: string) =>
    JSON.stringify(Bun.resolveSync(specifier, repoPath(`packages/${owner}/src`)))
  try {
    const entry = join(folder, 'entry.ts')
    const program = join(folder, process.platform === 'win32' ? 'program.exe' : 'program')
    await writeFile(
      entry,
      `import { computeLayout } from ${from('@open-pencil/taffy', 'core')}
import { parseFontFaceRules } from ${JSON.stringify(repoPath('packages/dom-css/src/import/font-faces.ts'))}
const harfbuzz = await import(${from('harfbuzzjs', 'core')})
console.log(JSON.stringify({
  taffy: typeof computeLayout,
  harfbuzz: typeof harfbuzz.Face,
  cssTree: typeof parseFontFaceRules
}))
`
    )
    await compileProgram([entry], { root: workspaceRoot(), outfile: program })
    const run = Bun.spawnSync([program], { cwd: folder })
    expect(run.stderr.toString()).toBe('')
    expect(JSON.parse(run.stdout.toString())).toEqual({
      taffy: 'function',
      harfbuzz: 'function',
      cssTree: 'function'
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
