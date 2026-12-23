import { expect, setDefaultTimeout, test } from 'bun:test'
import { appendFile, chmod, readdir, readFile, rename, symlink, unlink } from 'node:fs/promises'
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
function addFrame(path: string, name: string, beforeSave?: () => Promise<void>) {
  return editDocumentFile(path, path, async (save) => {
    const graph = await loadDocument(path)
    await beforeSave?.()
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

test('an edit through a link that leads elsewhere by its save changes neither file', async () => {
  const { path } = await writeFourPageFig()
  const { path: other } = await writeFourPageFig()
  const before = [await readFile(path), await readFile(other)]
  const link = join(dirname(path), 'link.fig')
  await symlink(path, link)
  const edit = addFrame(link, 'Added', async () => {
    await unlink(link)
    await symlink(other, link)
  })
  await expect(edit).rejects.toThrow('leads to another file by now')
  expect([await readFile(path), await readFile(other)]).toEqual(before)
})

test('a link named as a document edits a file whose own name has no extension', async () => {
  const { path } = await writeFourPageFig()
  const plain = join(dirname(path), 'plain')
  await rename(path, plain)
  await symlink(plain, path)
  await addFrame(path, 'Added')
  const graph = await loadDocument(path)
  const names = graph.getChildren(graph.getPages()[0].id).map((node) => node.name)
  expect(names).toEqual(['Frame 1', 'Added'])
})

test('a script that fails leaves the file free for the next command', async () => {
  const { path } = await writeFourPageFig()
  const failed = await runCLI(['eval', path, '--write', '--code', `throw new Error('no')`])
  expect(failed.exitCode).toBe(1)
  expect(await readdir(dirname(path))).toEqual([basename(path)])
})

test('a file another program changed since it was loaded is not written over', async () => {
  const { path } = await writeFourPageFig()
  const save = editDocumentFile(path, path, async (saveDocument) => {
    const graph = await loadDocument(path)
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
