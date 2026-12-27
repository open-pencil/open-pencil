import { expect, jest, test, vi } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { watchBrowserFile } from '@/app/document/io/watch/targets'

test.each([
  ['an older modified time', 8, 1],
  ['the same modified time and a different size', 10, 2]
] as const)('notices a replacement with %s once', async (_reason, lastModified, size) => {
  jest.useFakeTimers()
  const replacement = new File([new Uint8Array(size)], 'design.fig', { lastModified })
  const getFile = vi
    .fn(async () => replacement)
    .mockResolvedValueOnce(new File([new Uint8Array(1)], 'design.fig', { lastModified: 10 }))
  const handle = asDouble<FileSystemFileHandle>({ name: 'design.fig', kind: 'file', getFile })
  const reload = vi.fn()
  const stop = await watchBrowserFile(
    handle,
    () => handle,
    () => 0,
    () => null,
    reload,
    vi.fn()
  )
  try {
    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(1)
  } finally {
    stop()
    jest.useRealTimers()
  }
})

test('waits for the current file read before starting another poll', async () => {
  jest.useFakeTimers()
  const reading = Promise.withResolvers<File>()
  const initial = new File([], 'design.fig', { lastModified: 10 })
  const replacement = new File([], 'design.fig', { lastModified: 8 })
  const getFile = vi
    .fn(async () => replacement)
    .mockResolvedValueOnce(initial)
    .mockReturnValueOnce(reading.promise)
  const handle = asDouble<FileSystemFileHandle>({ name: 'design.fig', kind: 'file', getFile })
  const reload = vi.fn()
  const stop = await watchBrowserFile(
    handle,
    () => handle,
    () => 0,
    () => null,
    reload,
    vi.fn()
  )
  try {
    jest.advanceTimersByTime(6_000)
    expect(getFile).toHaveBeenCalledTimes(2)
    reading.resolve(replacement)
    await reading.promise
    expect(reload).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(getFile).toHaveBeenCalledTimes(3)
    expect(reload).toHaveBeenCalledTimes(1)
  } finally {
    reading.resolve(replacement)
    stop()
    jest.useRealTimers()
  }
})

test('ignores a pending read after watching has stopped', async () => {
  jest.useFakeTimers()
  const reading = Promise.withResolvers<File>()
  const initial = new File([], 'design.fig', { lastModified: 10 })
  const getFile = vi.fn().mockResolvedValueOnce(initial).mockReturnValueOnce(reading.promise)
  const handle = asDouble<FileSystemFileHandle>({ name: 'design.fig', kind: 'file', getFile })
  const reload = vi.fn()
  const stopWatching = vi.fn()
  const stop = await watchBrowserFile(
    handle,
    () => handle,
    () => 0,
    () => null,
    reload,
    stopWatching
  )
  try {
    jest.advanceTimersByTime(2_000)
    stop()
    reading.resolve(new File([], 'design.fig', { lastModified: 12 }))
    await reading.promise
    expect(reload).not.toHaveBeenCalled()
    expect(stopWatching).not.toHaveBeenCalled()
  } finally {
    stop()
    jest.useRealTimers()
  }
})

test('does not reload the app’s own write at the next poll or after the write window', async () => {
  jest.useFakeTimers()
  const writeTime = Date.now()
  const initial = new File([], 'design.fig', { lastModified: 10 })
  const saved = new File(['new content'], 'design.fig', { lastModified: 10 })
  const getFile = vi.fn(async () => saved).mockResolvedValueOnce(initial)
  const handle = asDouble<FileSystemFileHandle>({ name: 'design.fig', kind: 'file', getFile })
  const reload = vi.fn()
  const stop = await watchBrowserFile(
    handle,
    () => handle,
    () => writeTime,
    () => 10,
    reload,
    vi.fn()
  )
  try {
    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(reload).not.toHaveBeenCalled()
  } finally {
    stop()
    jest.useRealTimers()
  }
})

test('notices another program’s change made just after the app’s own save', async () => {
  jest.useFakeTimers()
  const writeTime = Date.now()
  const getFile = vi
    .fn(async () => new File(['theirs'], 'design.fig', { lastModified: 30 }))
    .mockResolvedValueOnce(new File([], 'design.fig', { lastModified: 10 }))
  const handle = asDouble<FileSystemFileHandle>({ name: 'design.fig', kind: 'file', getFile })
  const reload = vi.fn()
  const stop = await watchBrowserFile(
    handle,
    () => handle,
    () => writeTime,
    () => 20,
    reload,
    vi.fn()
  )
  try {
    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(reload).not.toHaveBeenCalled()

    jest.advanceTimersByTime(2_000)
    await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(1)
  } finally {
    stop()
    jest.useRealTimers()
  }
})
