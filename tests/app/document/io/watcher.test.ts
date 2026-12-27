import { expect, jest, test, vi } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createFileWatcher } from '@/app/document/io/watch/watcher'

function browserHandle(getFile: () => Promise<File>): FileSystemFileHandle {
  return asDouble<FileSystemFileHandle>({ kind: 'file', name: 'design.fig', getFile })
}

test('closing a file stops a browser watcher whose initial read is still pending', async () => {
  jest.useFakeTimers()
  const opened = createDeferred<File>()
  const getFile = vi.fn(() => opened.promise)
  const handle = browserHandle(getFile)
  const watcher = createFileWatcher({
    getFilePath: () => null,
    getFileHandle: () => handle,
    getLastWriteTime: () => 0,
    getSourceModified: () => null,
    reloadFromDisk: vi.fn()
  })

  try {
    const starting = watcher.startWatchingFile()
    expect(getFile).toHaveBeenCalledTimes(1)
    watcher.stopWatchingFile()
    opened.resolve(new File([], 'design.fig', { lastModified: 1 }))
    await starting

    jest.advanceTimersByTime(4_001)
    expect(getFile).toHaveBeenCalledTimes(1)
  } finally {
    watcher.stopWatchingFile()
    jest.useRealTimers()
  }
})

test('a read from the previous browser file cannot reload its replacement', async () => {
  jest.useFakeTimers()
  const pending = createDeferred<File>()
  const getFile = vi
    .fn<() => Promise<File>>()
    .mockResolvedValueOnce(new File([], 'design.fig', { lastModified: 1 }))
    .mockReturnValueOnce(pending.promise)
  let activeHandle = browserHandle(getFile)
  const reloadFromDisk = vi.fn()
  const watcher = createFileWatcher({
    getFilePath: () => null,
    getFileHandle: () => activeHandle,
    getLastWriteTime: () => 0,
    getSourceModified: () => null,
    reloadFromDisk
  })

  try {
    await watcher.startWatchingFile()
    jest.advanceTimersByTime(2_000)
    expect(getFile).toHaveBeenCalledTimes(2)
    activeHandle = browserHandle(async () => new File([], 'replacement.fig', { lastModified: 1 }))

    pending.resolve(new File([], 'design.fig', { lastModified: 2 }))
    await pending.promise
    expect(reloadFromDisk).not.toHaveBeenCalled()
  } finally {
    watcher.stopWatchingFile()
    jest.useRealTimers()
  }
})

test('an old watcher cannot stop the replacement when a pending read fails', async () => {
  jest.useFakeTimers()
  const pending = createDeferred<File>()
  const oldRead = vi
    .fn<() => Promise<File>>()
    .mockResolvedValueOnce(new File([], 'design.fig'))
    .mockReturnValueOnce(pending.promise)
  const newRead = vi.fn(async () => new File([], 'replacement.fig'))
  let activeHandle = browserHandle(oldRead)
  const watcher = createFileWatcher({
    getFilePath: () => null,
    getFileHandle: () => activeHandle,
    getLastWriteTime: () => 0,
    getSourceModified: () => null,
    reloadFromDisk: vi.fn()
  })

  try {
    await watcher.startWatchingFile()
    jest.advanceTimersByTime(2_000)
    expect(oldRead).toHaveBeenCalledTimes(2)
    activeHandle = browserHandle(newRead)
    await watcher.startWatchingFile()

    pending.reject(new DOMException('The old file is gone', 'NotFoundError'))
    await pending.promise.catch(() => undefined)
    jest.advanceTimersByTime(2_000)
    expect(newRead).toHaveBeenCalledTimes(2)
  } finally {
    watcher.stopWatchingFile()
    jest.useRealTimers()
  }
})

test('a late browser watch registration cannot replace the active disposer', async () => {
  jest.useFakeTimers()
  const opened = createDeferred<File>()
  const oldRead = vi.fn(() => opened.promise)
  const newRead = vi.fn(async () => new File([], 'replacement.fig'))
  let activeHandle = browserHandle(oldRead)
  const watcher = createFileWatcher({
    getFilePath: () => null,
    getFileHandle: () => activeHandle,
    getLastWriteTime: () => 0,
    getSourceModified: () => null,
    reloadFromDisk: vi.fn()
  })
  try {
    const oldStart = watcher.startWatchingFile()
    activeHandle = browserHandle(newRead)
    await watcher.startWatchingFile()
    opened.resolve(new File([], 'design.fig'))
    await oldStart
    watcher.stopWatchingFile()
    jest.advanceTimersByTime(4_001)
    expect(oldRead).toHaveBeenCalledTimes(1)
    expect(newRead).toHaveBeenCalledTimes(1)
  } finally {
    watcher.stopWatchingFile()
    jest.useRealTimers()
  }
})
