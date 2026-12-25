import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Set to `js` to run the JavaScript build even where a compiled program is installed, or to
 * `compiled` to fail instead of running it where no compiled program starts.
 */
export const CLI_ENV = 'OPENPENCIL_CLI'

/**
 * The packages that may hold this system's program, as `@open-pencil/cli-<name>`. On Linux both
 * C libraries are candidates: npm installs only the package whose `libc` matches, and a runtime
 * that installs both is left with one that cannot start, which the launcher then skips.
 */
export function programCandidates(platform = process.platform, arch = process.arch) {
  const os = platform === 'win32' ? 'windows' : platform
  return os === 'linux' ? [`linux-${arch}`, `linux-${arch}-musl`] : [`${os}-${arch}`]
}

/** How long the CPU check may take before the CLI runs as JavaScript. */
const CPU_CHECK_TIMEOUT_MS = 2000

/**
 * Whether an x64 CPU has AVX, which Bun needs for WebAssembly SIMD; the programs load their
 * engines as WebAssembly. Windows is not checked, as Node cannot read its CPU's features; on a CPU
 * without AVX there, such as some Pentium and Celeron models, `OPENPENCIL_CLI=js` runs the CLI.
 */
function hasAVX(platform = process.platform) {
  try {
    if (platform === 'linux')
      return /^flags\s*:.*\bavx\b/m.test(readFileSync('/proc/cpuinfo', 'utf8'))
    if (platform === 'darwin') {
      return (
        execFileSync('sysctl', ['-n', 'hw.optional.avx1_0'], {
          encoding: 'utf8',
          timeout: CPU_CHECK_TIMEOUT_MS
        }).trim() === '1'
      )
    }
  } catch {
    return false
  }
  return true
}

/** A package's version from its manifest. */
function versionOf(manifest) {
  return JSON.parse(readFileSync(manifest, 'utf8')).version
}

/**
 * The compiled programs installed for this system, best first; none where the CLI runs as
 * JavaScript. A program counts only at this CLI's own version, as each is the whole CLI: a
 * dependency tree may resolve another version of its package.
 */
export function installedPrograms() {
  if (process.env[CLI_ENV] === 'js') return []
  if (process.arch === 'x64' && !hasAVX()) return []
  const version = versionOf(new URL('../package.json', import.meta.url))
  const file = process.platform === 'win32' ? 'dist/openpencil.exe' : 'dist/openpencil'
  return programCandidates().flatMap((name) => {
    try {
      const resolve = (path) =>
        fileURLToPath(import.meta.resolve(`@open-pencil/cli-${name}/${path}`))
      const path = resolve(file)
      return existsSync(path) && versionOf(resolve('package.json')) === version ? [path] : []
    } catch {
      return []
    }
  })
}
