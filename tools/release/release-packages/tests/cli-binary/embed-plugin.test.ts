import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { embedDependencyFiles } from '#release/cli-binary/embed-plugin'

import { repoPath } from '@open-pencil/test-support/paths'

test('a compiled program reads the files its dependencies keep beside themselves', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'openpencil-embed-'))
  const from = (specifier: string, owner: string) =>
    JSON.stringify(Bun.resolveSync(specifier, repoPath(`packages/${owner}/src`)))
  try {
    const entry = join(folder, 'entry.ts')
    const program = join(folder, process.platform === 'win32' ? 'program.exe' : 'program')
    await writeFile(
      entry,
      `import { computeLayout } from ${from('@open-pencil/taffy', 'core')}
import { string } from ${from('css-tree', 'dom-css')}
import { compileTailwindCSS } from ${JSON.stringify(repoPath('packages/dom-css/src/import/tailwind.ts'))}
const harfbuzz = await import(${from('harfbuzzjs', 'core')})
console.log(JSON.stringify({
  taffy: typeof computeLayout,
  harfbuzz: typeof harfbuzz.Face,
  cssTree: string.encode('a'),
  tailwind: (await compileTailwindCSS('flex')).includes('display: flex')
}))
`
    )
    const built = await Bun.build({
      entrypoints: [entry],
      target: 'bun',
      plugins: [embedDependencyFiles()],
      compile: { outfile: program }
    })
    expect(built.success).toBe(true)
    const run = Bun.spawnSync([program], { cwd: folder })
    expect(run.stderr.toString()).toBe('')
    expect(JSON.parse(run.stdout.toString())).toEqual({
      taffy: 'function',
      harfbuzz: 'function',
      cssTree: '"a"',
      tailwind: true
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
