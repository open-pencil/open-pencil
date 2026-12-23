import { expect, setDefaultTimeout, test } from 'bun:test'
import { appendFile, chmod, readdir, readFile, realpath, symlink, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { writeFourPageFig } from '#cli-tests/helpers/fig'
import { runCLI } from '#cli-tests/helpers/run'

import { createDeferred } from '@open-pencil/std/async'
import { sleep } from '@open-pencil/std/timing'

import { editDocumentFile, loadDocument } from '#cli/headless'

setDefaultTimeout(120_000)

test('commands editing one file at once keep every edit, also through a link', async () => {
  const { path } = await writeFourPageFig()
  const link = join(dirname(path), 'link.fig')
  await symlink(path, link)
  const names = ['One', 'Two', 'Three', 'Four']

  const runs = await Promise.all(
    names.map((name, index) =>
      runCLI([
        'eval',
        index % 2 ? link : path,
        '--write',
        '--code',
        `figma.createFrame().name = '${name}'`
      ])
    )
  )

  expect(runs.map((run) => run.exitCode)).toEqual([0, 0, 0, 0])
  const graph = await loadDocument(path)
  const saved = graph.getChildren(graph.getPages()[0].id).map((node) => node.name)
  expect(saved.toSorted()).toEqual(['Frame 1', ...names].toSorted())
  expect((await readdir(dirname(path))).toSorted()).toEqual(['link.fig', basename(path)].toSorted())
})

/** Adds a frame named `name` to the file, after `beforeSave`. */
function addFrame(path: string, name: string, beforeSave?: (source: string) => Promise<void>) {
  return editDocumentFile(path, path, async (source, save) => {
    const graph = await loadDocument(source)
    await beforeSave?.(source)
    graph.createNode('FRAME', graph.getPages()[0].id, { name })
    await save(graph)
  })
}

test('an edit loads the file only once the edit before it is saved', async () => {
  const { path } = await writeFourPageFig()
  const second = createDeferred<undefined>()
  let loaded = false
  let secondEdit: Promise<void> | undefined
  await addFrame(path, 'First', async () => {
    secondEdit = addFrame(path, 'Second', async () => {
      loaded = true
      second.resolve(undefined)
    })
    // Without turns the second edit loads within this; with them it cannot until this one ends.
    await Promise.race([second.promise, sleep(500)])
    expect(loaded).toBe(false)
  })
  await secondEdit
  const graph = await loadDocument(path)
  const names = graph.getChildren(graph.getPages()[0].id).map((node) => node.name)
  expect(names).toEqual(['Frame 1', 'First', 'Second'])
})

test('an edit waiting through a link edits the file it waited for', async () => {
  const [{ path }, { path: other }] = [await writeFourPageFig(), await writeFourPageFig()]
  const link = join(dirname(path), 'link.fig')
  await symlink(path, link)
  let waiting: Promise<void> | undefined
  let source: string | undefined
  await addFrame(path, 'First', async () => {
    waiting = addFrame(link, 'Second', async (loaded) => {
      source = loaded
    })
    await sleep(200)
    await unlink(link)
    await symlink(other, link)
  })
  await waiting
  expect(source).toBe(await realpath(path))
})

test('a script that fails leaves the file free for the next command', async () => {
  const { path } = await writeFourPageFig()
  const failed = await runCLI(['eval', path, '--write', '--code', `throw new Error('no')`])
  expect(failed.exitCode).toBe(1)
  expect(await readdir(dirname(path))).toEqual([basename(path)])
})

test('a file another program changed since it was loaded is not written over', async () => {
  const { path } = await writeFourPageFig()
  const save = editDocumentFile(path, path, async (source, saveDocument) => {
    const graph = await loadDocument(source)
    await appendFile(path, 'changed')
    await saveDocument(graph)
  })
  await expect(save).rejects.toThrow('was changed by another program meanwhile')
  expect((await readFile(path)).toString('latin1')).toEndWith('changed')
  expect(await readdir(dirname(path))).toEqual([basename(path)])
})

test.skipIf(process.platform === 'win32')(
  'a file in a folder that takes no new files is edited without waiting',
  async () => {
    const { path } = await writeFourPageFig()
    await chmod(dirname(path), 0o555)
    try {
      await addFrame(path, 'Added')
    } finally {
      await chmod(dirname(path), 0o755)
    }
    const graph = await loadDocument(path)
    const names = graph.getChildren(graph.getPages()[0].id).map((node) => node.name)
    expect(names).toEqual(['Frame 1', 'Added'])
  }
)
