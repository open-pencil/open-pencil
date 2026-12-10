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
}

/**
 * AppLocalData held in memory behind the plugin-fs commands the app cache uses: files by path,
 * folders implied by them. Seed it with `files`; the returned map is the live store.
 */
export async function mockAppLocalData(
  files: Record<string, Uint8Array> = {},
  { vanishBeforeStat = [], unreadableFolder, failRename = false }: MockAppLocalDataOptions = {}
): Promise<Map<string, MockFile>> {
  let clock = 0
  const stored = new Map(
    Object.entries(files).map(([path, data]) => [path, { data, modified: ++clock }] as const)
  )
  await mockTauriIPC((cmd, args, options) => {
    if (cmd === 'plugin:fs|mkdir') return null
    if (cmd === 'plugin:fs|write_file') {
      stored.set(pathHeader(options), {
        data: new Uint8Array(args as Uint8Array),
        modified: ++clock
      })
      return null
    }
    if (cmd === 'plugin:fs|rename') {
      if (failRename) throw new Error('no space left on device')
      const { oldPath, newPath } = args as { oldPath: string; newPath: string }
      const file = stored.get(oldPath)
      if (!file) throw new Error(`missing ${oldPath}`)
      stored.delete(oldPath)
      stored.set(newPath, file)
      return null
    }
    const { path } = args as { path: string }
    if (cmd === 'plugin:fs|read_file') {
      const file = stored.get(path)
      if (!file) throw new Error(`missing ${path}`)
      return [...file.data]
    }
    if (cmd === 'plugin:fs|remove') {
      for (const key of stored.keys()) {
        if (key === path || key.startsWith(`${path}/`)) stored.delete(key)
      }
      return null
    }
    if (cmd === 'plugin:fs|exists') {
      return stored.has(path) || childrenOf(stored, path).size > 0
    }
    if (cmd === 'plugin:fs|read_dir') {
      if (path === unreadableFolder) throw new Error(`forbidden path: ${path}`)
      const children = childrenOf(stored, path)
      if (children.size === 0) throw new Error(`missing ${path}`)
      return [...children].map(([name, isDirectory]) => ({
        name,
        isDirectory,
        isFile: !isDirectory,
        isSymlink: false
      }))
    }
    if (cmd === 'plugin:fs|stat') {
      if (vanishBeforeStat.includes(path)) stored.delete(path)
      const file = stored.get(path)
      if (!file) throw new Error(`missing ${path}`)
      return {
        isFile: true,
        isDirectory: false,
        isSymlink: false,
        size: file.data.byteLength,
        mtime: file.modified,
        atime: null,
        birthtime: null
      }
    }
    throw new Error(`unexpected ${cmd}`)
  })
  return stored
}
