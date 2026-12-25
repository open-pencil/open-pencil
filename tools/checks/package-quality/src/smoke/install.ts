import { mkdir } from 'node:fs/promises'

import { runCommand, type PackageManifest } from '@open-pencil/package-artifacts-tools'

const INIT_TIMEOUT_MS = 60_000
const INSTALL_TIMEOUT_MS = 120_000

/** The C library this process runs on, as npm's `libc` field names it; `null` off Linux. */
function currentLibc(): string | null {
  if (process.platform !== 'linux') return null
  const report: unknown = process.report.getReport()
  const header: unknown =
    typeof report === 'object' && report ? Reflect.get(report, 'header') : null
  const glibc =
    typeof header === 'object' && header ? Reflect.get(header, 'glibcVersionRuntime') : null
  return glibc ? 'glibc' : 'musl'
}

/** The system npm checks a package's `os`, `cpu` and `libc` lists against. */
export interface InstallSystem {
  os: string
  cpu: string
  /** `null` off Linux, where npm installs no package that names a C library. */
  libc: string | null
}

/** Whether `value` passes a list such as `["linux"]` or `["!win32"]`, as npm checks it. */
function listAllows(list: readonly string[], value: string): boolean {
  const excluded = list.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1))
  const included = list.filter((entry) => !entry.startsWith('!'))
  if (excluded.includes(value)) return false
  return included.length === 0 || included.includes(value)
}

/** Whether npm installs a package on `system`, by its `os`, `cpu` and `libc` lists. */
export function installsHere(
  manifest: Pick<PackageManifest, 'os' | 'cpu' | 'libc'>,
  system: InstallSystem = { os: process.platform, cpu: process.arch, libc: currentLibc() }
): boolean {
  return (
    listAllows(manifest.os ?? [], system.os) &&
    listAllows(manifest.cpu ?? [], system.cpu) &&
    (manifest.libc === undefined ||
      (system.libc !== null && listAllows(manifest.libc, system.libc)))
  )
}

export async function installPackedPackages(
  consumerDirectory: string,
  tarballs: string[]
): Promise<void> {
  await mkdir(consumerDirectory, { recursive: true })
  await runCommand({
    command: 'npm',
    args: ['init', '-y'],
    cwd: consumerDirectory,
    timeoutMs: INIT_TIMEOUT_MS
  })
  await runCommand({
    command: 'npm',
    args: ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs],
    cwd: consumerDirectory,
    timeoutMs: INSTALL_TIMEOUT_MS
  })
}
