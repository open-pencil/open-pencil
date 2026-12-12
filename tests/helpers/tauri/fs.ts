import { mockTauriIPC } from '#tests/helpers/tauri/mocks'

export interface MockFile {
  data: Uint8Array
  modified: number
}

function pathHeader(options: unknown): string {
  const headers = (options as { headers: { path: string } }).headers
  return decodeURIComponent(headers.path)
}

function childrenOf(files: Map<string, MockFile>, path: string) {
  const children = new Map<string, boolean>()
  for (const file of files.keys()) {
    if (!file.startsWith(`${path}/`)) continue
    const [name, ...rest] = file.slice(path.length + 1).split('/')
    children.set(name, rest.length > 0)
  }
  return children
}

export interface MockAppLocalDataOptions {
  /** Paths whose file is gone by the time it is read for its size, as a file renamed away. */
  vanishBeforeStat?: readonly string[]
  /** A folder whose listing fails although it exists, as one the app may not read. */
  unreadableFolder?: string
  /** Every rename fails, as when the disk fills between writing a file and moving it. */
  failRename?: boolean
  /** A path whose removal fails, as a folder another process holds open. */
  unremovable?: string
  /** Awaited before each file's size is read, so a test can hold a measurement mid-walk. */
  beforeStat?: (path: string) => Promise<void> | void
}

/**
 * AppLocalData held in memory behind the plugin-fs commands the app cache uses: files by path,
 * folders implied by them. Seed it with `files`; the returned map is the live store.
 */
export async function mockAppLocalData(
  files: Record<string, Uint8Array> = {},
  {
    vanishBeforeStat = [],
    unreadableFolder,
    failRename = false,
    unremovable,
    beforeStat
  }: MockAppLocalDataOptions = {}
): Promise<Map<string, MockFile>> {
  let clock = 0
  const stored = new Map(
    Object.entries(files).map(([path, data]) => [path, { data, modified: ++clock }] as const)
  )
  const file = (path: string) => {
    const found = stored.get(path)
    if (!found) throw new Error(`missing ${path}`)
    return found
  }
  const pathOf = (args: unknown) => (args as { path: string }).path
  const commands: Record<string, (args: unknown, options: unknown) => unknown> = {
    mkdir: () => null,
    write_file: (args, options) => {
      stored.set(pathHeader(options), {
        data: new Uint8Array(args as Uint8Array),
        modified: ++clock
      })
      return null
    },
    rename: (args) => {
      if (failRename) throw new Error('no space left on device')
      const { oldPath, newPath } = args as { oldPath: string; newPath: string }
      stored.set(newPath, file(oldPath))
      stored.delete(oldPath)
      return null
    },
    read_file: (args) => [...file(pathOf(args)).data],
    remove: (args) => {
      const path = pathOf(args)
      if (path === unremovable) throw new Error(`resource busy: ${path}`)
      for (const key of stored.keys()) {
        if (key === path || key.startsWith(`${path}/`)) stored.delete(key)
      }
      return null
    },
    exists: (args) => stored.has(pathOf(args)) || childrenOf(stored, pathOf(args)).size > 0,
    read_dir: (args) => {
      const path = pathOf(args)
      if (path === unreadableFolder) throw new Error(`forbidden path: ${path}`)
      const children = childrenOf(stored, path)
      if (children.size === 0) throw new Error(`missing ${path}`)
      return [...children].map(([name, isDirectory]) => ({
        name,
        isDirectory,
        isFile: !isDirectory,
        isSymlink: false
      }))
    },
    stat: async (args) => {
      const path = pathOf(args)
      await beforeStat?.(path)
      if (vanishBeforeStat.includes(path)) stored.delete(path)
      const found = file(path)
      return {
        isFile: true,
        isDirectory: false,
        isSymlink: false,
        size: found.data.byteLength,
        mtime: found.modified,
        atime: null,
        birthtime: null
      }
    }
  }
  await mockTauriIPC((cmd, args, options) => {
    const command = commands[cmd.replace('plugin:fs|', '')]
    if (!command) throw new Error(`unexpected ${cmd}`)
    return command(args, options)
  })
  return stored
}
