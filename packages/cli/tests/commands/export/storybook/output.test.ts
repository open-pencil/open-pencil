import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CLI_ENTRY } from '#cli-tests/helpers/paths'
import { runCLI } from '#cli-tests/helpers/run'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { makeSceneGraph } from '@open-pencil/test-support/scene' /** A Storybook export without font files, which come from the network these tests leave out. */
const STORYBOOK_EXPORT = ['--format', 'storybook', '--fonts', 'none']

/** Static stories, whose files and design images most of these tests manage. */
const STORYBOOK = [...STORYBOOK_EXPORT, '--framework', 'html']

setDefaultTimeout(30_000)

const io = new IORegistry(BUILTIN_IO_FORMATS)
const MANIFEST = '.openpencil-stories.json'

/** Entries a user sees in the output folder; the manifest is a dot file. */
async function outputEntries(output: string): Promise<string[]> {
  return (await readdir(output)).filter((entry) => !entry.startsWith('.')).sort()
}

async function writeComponentFixture(dir: string, names: string[], file = 'library.fig') {
  const figPath = join(dir, file)
  const graph = makeSceneGraph()
  const page = graph.addPage('Library')
  for (const name of names) graph.createNode('COMPONENT', page.id, { name, width: 32, height: 16 })
  const result = await io.writeDocument('fig', graph)
  await Bun.write(figPath, result.data as Uint8Array)
  return figPath
}

test('export CLI writes Storybook stories with design images', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')

  const { stdout, stderr, exitCode } = await runCLI([
    'export',
    figPath,
    ...STORYBOOK,
    '--font-policy',
    'allow',
    '--output',
    output
  ])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  expect(stdout).toContain('Exported 1 story files')
  const story = await Bun.file(join(output, 'Badge.stories.ts')).text()
  expect(story).toContain("from '@storybook/html-vite'")
  // Titled by the document's file name; its one page with components adds no level.
  expect(story).toContain("title: 'library/Badge'")
  const manifest: unknown = JSON.parse(await Bun.file(join(output, MANIFEST)).text())
  expect(manifest).toEqual({
    version: 1,
    files: {
      'Badge.design/Default.png': { source: '../library.fig', page: 'Library' },
      'Badge.stories.ts': { source: '../library.fig', page: 'Library' }
    }
  })
  const png = new Uint8Array(await Bun.file(join(output, 'Badge.design/Default.png')).arrayBuffer())
  expect(new TextDecoder().decode(png.slice(1, 4))).toBe('PNG')
})

test('export CLI replaces stale generated stories and keeps hand-written ones', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  const setup = await runCLI(['export', await writeComponentFixture(dir, ['Old']), ...args])
  expect(setup.exitCode).toBe(0)
  await Bun.write(join(output, 'Mine.stories.ts'), 'export default {}\n')

  const { exitCode } = await runCLI(['export', await writeComponentFixture(dir, ['New']), ...args])

  expect(exitCode).toBe(0)
  expect(await Bun.file(join(output, 'Old.stories.ts')).exists()).toBe(false)
  expect(await Bun.file(join(output, 'New.stories.ts')).exists()).toBe(true)
  expect((await outputEntries(output)).some((entry) => entry.endsWith('.design'))).toBe(false)
  expect(await Bun.file(join(output, 'Mine.stories.ts')).text()).toBe('export default {}\n')
})

test('export CLI re-exports generated components into the folder it wrote them to', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const args = [
    ...STORYBOOK_EXPORT,
    '--framework',
    'react',
    '--no-design-images',
    '--output',
    output
  ]
  for (const name of ['Old', 'New']) {
    const { exitCode } = await runCLI(['export', await writeComponentFixture(dir, [name]), ...args])
    expect(exitCode).toBe(0)
  }
  // The component and its stylesheet are the export's own, replaced like its stories.
  expect(await Bun.file(join(output, 'New.tsx')).exists()).toBe(true)
  expect(await Bun.file(join(output, 'Old.tsx')).exists()).toBe(false)
  expect(await Bun.file(join(output, 'Old.module.css')).exists()).toBe(false)
})

test('export CLI --css tailwind styles components with utilities instead of a stylesheet', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const args = [...STORYBOOK_EXPORT, '--framework', 'react', '--no-design-images']

  const invalid = await runCLI(['export', figPath, ...args, '--css', 'sass', '--output', output])
  expect(invalid.exitCode).toBe(1)
  expect(invalid.stderr).toContain('Use inline, tailwind, tailwind-variants')

  const { exitCode } = await runCLI([
    'export',
    figPath,
    ...args,
    '--css',
    'tailwind',
    '--output',
    output
  ])
  expect(exitCode).toBe(0)
  expect(await outputEntries(output)).toEqual(['Badge.stories.ts', 'Badge.tsx'])
  expect(await Bun.file(join(output, 'Badge.tsx')).text()).toContain('"group/badge w-8 h-4')
})

test('export CLI --csf 4 writes stories from the project preview, and only for React and Vue', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const args = [...STORYBOOK_EXPORT, '--no-design-images', '--output', output]

  const invalid = await runCLI(['export', figPath, ...args, '--csf', '5'])
  expect(invalid.exitCode).toBe(1)
  expect(invalid.stderr).toContain('Use 3 or 4')
  const html = await runCLI(['export', figPath, ...args, '--framework', 'html', '--csf', '4'])
  expect(html.exitCode).toBe(1)
  expect(html.stderr).toContain('HTML renderer has no definePreview')
  const previewAlone = await runCLI(['export', figPath, ...args, '--preview', '#preview'])
  expect(previewAlone.exitCode).toBe(1)
  expect(previewAlone.stderr).toContain('add --csf 4')

  const { exitCode } = await runCLI([
    'export',
    figPath,
    ...args,
    '--framework',
    'vue',
    '--csf',
    '4',
    '--preview',
    '../.storybook/preview'
  ])
  expect(exitCode).toBe(0)
  const stories = await Bun.file(join(output, 'Badge.stories.ts')).text()
  expect(stories).toContain("import preview from '../.storybook/preview'")
  expect(stories).toContain('const meta = preview.meta({')
  expect(stories).toContain('export const Default = meta.story(')
})

test('export CLI --css tailwind-variants chooses utilities with a tv() call', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const { exitCode } = await runCLI([
    'export',
    figPath,
    ...STORYBOOK_EXPORT,
    '--framework',
    'react',
    '--no-design-images',
    '--css',
    'tailwind-variants',
    '--output',
    output
  ])
  expect(exitCode).toBe(0)
  expect(await outputEntries(output)).toEqual(['Badge.stories.ts', 'Badge.tsx'])
  const source = await Bun.file(join(output, 'Badge.tsx')).text()
  expect(source).toContain('import { tv } from "tailwind-variants"')
  expect(source).toContain('root: "group/badge w-8 h-4')
})

test('export CLI keeps stories of other documents and refuses to overwrite them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  for (const [names, file] of [
    [['Card'], 'library.fig'],
    [['Chip'], 'b.fig']
  ] as const) {
    const setup = await runCLI([
      'export',
      await writeComponentFixture(dir, [...names], file),
      ...args
    ])
    expect(setup.exitCode).toBe(0)
  }
  expect(await Bun.file(join(output, 'Card.stories.ts')).exists()).toBe(true)
  expect(await Bun.file(join(output, 'Chip.stories.ts')).exists()).toBe(true)

  await Bun.write(join(output, 'Mine.stories.ts'), 'export default {}\n')
  const { stderr, exitCode } = await runCLI([
    'export',
    await writeComponentFixture(dir, ['Card', 'Mine']),
    ...args
  ])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('Mine.stories.ts was not generated by this export')
  expect(await Bun.file(join(output, 'Mine.stories.ts')).text()).toBe('export default {}\n')
  expect(await Bun.file(join(output, 'Card.stories.ts')).exists()).toBe(true)
})

test('export CLI --page replaces that page and keeps the stories of other pages', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = join(dir, 'library.fig')
  const writeDocument = async (second: string) => {
    const graph = makeSceneGraph()
    graph.createNode('COMPONENT', graph.addPage('One').id, { name: 'Kept', width: 8, height: 8 })
    graph.createNode('COMPONENT', graph.addPage('Two').id, { name: second, width: 8, height: 8 })
    const result = await io.writeDocument('fig', graph)
    await Bun.write(figPath, result.data as Uint8Array)
  }
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  await writeDocument('Old')
  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)

  await writeDocument('New')
  const { exitCode } = await runCLI(['export', figPath, '--page', 'Two', ...args])

  expect(exitCode).toBe(0)
  expect(await Bun.file(join(output, 'Kept.stories.ts')).exists()).toBe(true)
  expect(await Bun.file(join(output, 'New.stories.ts')).exists()).toBe(true)
})

test('export CLI tells apart documents that share a file name', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  for (const [folder, name] of [
    ['a', 'Card'],
    ['b', 'Chip']
  ]) {
    await mkdir(join(dir, folder))
    const figPath = await writeComponentFixture(join(dir, folder), [name])
    expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  }

  expect(await Bun.file(join(output, 'Card.stories.ts')).exists()).toBe(true)
  expect(await Bun.file(join(output, 'Chip.stories.ts')).exists()).toBe(true)
})

test('export CLI --page refuses to renumber stories of other pages', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = join(dir, 'library.fig')
  const writeDocument = async (first: string) => {
    const graph = makeSceneGraph()
    graph.createNode('COMPONENT', graph.addPage('One').id, { name: first, width: 8, height: 8 })
    graph.createNode('COMPONENT', graph.addPage('Two').id, { name: 'Card', width: 8, height: 8 })
    const result = await io.writeDocument('fig', graph)
    await Bun.write(figPath, result.data as Uint8Array)
  }
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  await writeDocument('Card')
  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  expect(await outputEntries(output)).toEqual(['Card.stories.ts', 'Card2.stories.ts'])

  // Renaming page One's Card renumbers page Two's story onto page One's Card.stories.ts.
  await writeDocument('Badge')
  const pageExport = await runCLI(['export', figPath, '--page', 'Two', ...args])
  expect(pageExport.exitCode).toBe(1)
  expect(pageExport.stderr).toContain('holds page One of')
  expect(await outputEntries(output)).toEqual(['Card.stories.ts', 'Card2.stories.ts'])

  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  expect(await outputEntries(output)).toEqual(['Badge.stories.ts', 'Card.stories.ts'])
})

test('export CLI refuses to overwrite a design image it did not generate', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  await mkdir(join(output, 'Badge.design'), { recursive: true })
  await Bun.write(join(output, 'Badge.design/Default.png'), 'mine')

  const { stderr, exitCode } = await runCLI([
    'export',
    figPath,
    ...STORYBOOK,
    '--font-policy',
    'allow',
    '--output',
    output
  ])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('Default.png was not generated by this export')
  expect(await Bun.file(join(output, 'Badge.design/Default.png')).text()).toBe('mine')
})

test('export CLI keeps files it did not generate in a design folder', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--font-policy', 'allow', '--output', output]
  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  await Bun.write(join(output, 'Badge.design/notes.txt'), 'mine')

  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)

  expect((await readdir(join(output, 'Badge.design'))).sort()).toEqual(['Default.png', 'notes.txt'])
})

test('export CLI removes the design folder of a deleted component', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--font-policy', 'allow', '--output', output]
  const badge = await writeComponentFixture(dir, ['Badge'])
  expect((await runCLI(['export', badge, ...args])).exitCode).toBe(0)

  const chip = await writeComponentFixture(dir, ['Chip'])
  expect((await runCLI(['export', chip, ...args])).exitCode).toBe(0)

  expect(await outputEntries(output)).toEqual(['Chip.design', 'Chip.stories.ts'])
})

test('export CLI refuses a design folder that links outside the output', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--font-policy', 'allow', '--output', output]
  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  const outside = join(dir, 'outside')
  await mkdir(outside)
  await Bun.write(join(outside, 'Default.png'), 'keep')
  await rm(join(output, 'Badge.design'), { recursive: true })
  await symlink(outside, join(output, 'Badge.design'))

  const { stderr, exitCode } = await runCLI(['export', figPath, ...args])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('Badge.design is not a folder')
  expect(await Bun.file(join(outside, 'Default.png')).text()).toBe('keep')
  expect(await Bun.file(join(output, 'Badge.stories.ts')).exists()).toBe(true)
})

test('export CLI --beside writes the stories of every matched document next to it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  await mkdir(join(dir, 'button'))
  await mkdir(join(dir, 'forms/input'), { recursive: true })
  await writeComponentFixture(join(dir, 'button'), ['Button'], 'button.fig')
  await writeComponentFixture(join(dir, 'forms/input'), ['Input'], 'input.fig')

  const { stdout, stderr, exitCode } = await runCLI([
    'export',
    join(dir, '**/*.fig'),
    ...STORYBOOK,
    '--no-design-images',
    '--beside'
  ])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  expect(stdout).toContain('Exported 1 story files from')
  expect(await outputEntries(join(dir, 'button'))).toEqual(['Button.stories.ts', 'button.fig'])
  expect(await outputEntries(join(dir, 'forms/input'))).toEqual(['Input.stories.ts', 'input.fig'])
  const manifest: unknown = JSON.parse(await Bun.file(join(dir, 'button', MANIFEST)).text())
  expect(manifest).toEqual({
    version: 1,
    files: { 'Button.stories.ts': { source: 'button.fig', page: 'Library' } }
  })
})

test('export CLI expands an extglob pattern', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  await writeComponentFixture(dir, ['Card'], 'card.fig')
  await writeComponentFixture(dir, ['Chip'], 'chip.fig')
  await writeComponentFixture(dir, ['Draft'], 'draft.fig')

  const { stderr, exitCode } = await runCLI([
    'export',
    join(dir, '+(card|chip).fig'),
    ...STORYBOOK,
    '--no-design-images',
    '--beside'
  ])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  const manifest: unknown = JSON.parse(await Bun.file(join(dir, MANIFEST)).text())
  expect(manifest).toEqual({
    version: 1,
    files: {
      'Card.stories.ts': { source: 'card.fig', page: 'Library' },
      'Chip.stories.ts': { source: 'chip.fig', page: 'Library' }
    }
  })
})

test('export CLI opens a document whose name contains glob syntax', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const file = await writeComponentFixture(dir, ['Card'], 'card[1].fig')

  const { stderr, exitCode } = await runCLI([
    'export',
    file,
    ...STORYBOOK,
    '--no-design-images',
    '--beside'
  ])

  expect(stderr).toBe('')
  expect(exitCode).toBe(0)
  const manifest: unknown = JSON.parse(await Bun.file(join(dir, MANIFEST)).text())
  expect(manifest).toEqual({
    version: 1,
    files: { 'Card.stories.ts': { source: 'card[1].fig', page: 'Library' } }
  })
})

test('export CLI --beside records documents that share a folder in one manifest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const card = await writeComponentFixture(dir, ['Card'], 'card.fig')
  const chip = await writeComponentFixture(dir, ['Chip'], 'chip.fig')

  // A shell expands an unquoted glob into several arguments.
  const { exitCode } = await runCLI([
    'export',
    card,
    chip,
    ...STORYBOOK,
    '--no-design-images',
    '--beside'
  ])

  expect(exitCode).toBe(0)
  const manifest: unknown = JSON.parse(await Bun.file(join(dir, MANIFEST)).text())
  expect(manifest).toEqual({
    version: 1,
    files: {
      'Card.stories.ts': { source: 'card.fig', page: 'Library' },
      'Chip.stories.ts': { source: 'chip.fig', page: 'Library' }
    }
  })
})

test('export CLI needs an output choice and one document for --page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  await writeComponentFixture(dir, ['Card'], 'card.fig')
  await writeComponentFixture(dir, ['Chip'], 'chip.fig')
  const pattern = join(dir, '*.fig')
  const storybook = [...STORYBOOK, '--no-design-images']

  const noOutput = await runCLI(['export', pattern, ...storybook])
  expect(noOutput.exitCode).toBe(1)
  expect(noOutput.stderr).toContain('2 documents need --beside')

  const page = await runCLI(['export', pattern, ...storybook, '--beside', '--page', 'Library'])
  expect(page.exitCode).toBe(1)
  expect(page.stderr).toContain('--page names a page of one document')

  const none = await runCLI(['export', join(dir, '*.pen'), ...storybook, '--beside'])
  expect(none.exitCode).toBe(1)
  expect(none.stderr).toContain('No documents match')

  expect(await outputEntries(dir)).toEqual(['card.fig', 'chip.fig'])
})

test('export CLI exports the other documents when one fails, then exits 1', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  await writeComponentFixture(dir, ['Card'], 'a.fig')
  await writeComponentFixture(dir, [], 'b.fig')

  const { stderr, exitCode } = await runCLI([
    'export',
    join(dir, '*.fig'),
    ...STORYBOOK,
    '--no-design-images',
    '--beside'
  ])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('b.fig: No components found')
  expect(await Bun.file(join(dir, 'Card.stories.ts')).exists()).toBe(true)
})

test('export CLI --watch re-exports stories when the document changes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['First'])
  const output = join(dir, 'stories')
  const proc = Bun.spawn(
    [
      process.execPath,
      CLI_ENTRY,
      'export',
      figPath,
      '--format',
      'storybook',
      '--no-design-images',
      '--watch',
      '--output',
      output
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  )
  try {
    const reader = proc.stdout.getReader()
    let seen = ''
    const waitFor = async (text: string) => {
      while (!seen.includes(text)) {
        const { value, done } = await reader.read()
        if (done) throw new Error(`CLI exited before printing "${text}": ${seen}`)
        seen += new TextDecoder().decode(value)
      }
    }
    await waitFor('Watching')
    await writeComponentFixture(dir, ['Second'])
    const until = Date.now() + 10_000
    while (!(await Bun.file(join(output, 'Second.stories.ts')).exists())) {
      if (Date.now() > until) throw new Error(`No re-export after the change: ${seen}`)
      await Bun.sleep(50)
    }
    expect(await Bun.file(join(output, 'First.stories.ts')).exists()).toBe(false)
  } finally {
    proc.kill()
  }
})

test('export CLI rejects Storybook export of a document without components', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, [])

  const { stderr, exitCode } = await runCLI([
    'export',
    figPath,
    ...STORYBOOK,
    '--output',
    join(dir, 'stories')
  ])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('No components found in the document.')
})

test('export CLI refuses a manifest that lists files outside the output', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  await Bun.write(join(dir, 'outside.png'), 'keep')
  await Bun.write(
    join(output, MANIFEST),
    JSON.stringify({
      version: 1,
      files: { '../outside.png': { source: '../library.fig', page: 'Library' } }
    })
  )

  const { stderr, exitCode } = await runCLI([
    'export',
    figPath,
    ...STORYBOOK,
    '--no-design-images',
    '--output',
    output
  ])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('is not a valid OpenPencil stories manifest')
  expect(await Bun.file(join(dir, 'outside.png')).text()).toBe('keep')
})

test('export CLI treats stories as foreign once the manifest is gone', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-storybook-cli-'))
  const figPath = await writeComponentFixture(dir, ['Badge'])
  const output = join(dir, 'stories')
  const args = [...STORYBOOK, '--no-design-images', '--output', output]
  expect((await runCLI(['export', figPath, ...args])).exitCode).toBe(0)
  await rm(join(output, MANIFEST))

  const { stderr, exitCode } = await runCLI(['export', figPath, ...args])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('Badge.stories.ts was not generated by this export')
})
