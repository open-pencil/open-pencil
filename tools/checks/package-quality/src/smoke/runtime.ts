import { join } from 'node:path'

import {
  concreteImportSpecifiers,
  runCommand,
  type CommandRequest,
  type PackageManifest
} from '@open-pencil/package-artifacts-tools'
import { packageBinTargets } from '@open-pencil/package-artifacts-tools/tarball'

import { runPackageChecks } from '../checks/run'

export type RuntimeName = 'bun' | 'node'
const RUNTIMES = ['node', 'bun'] as const
const IMPORT_CONCURRENCY = 4

const RUNTIME_TIMEOUT_MS = 30_000

function runtimeEvalArgs(runtime: RuntimeName, code: string): string[] {
  return runtime === 'node' ? ['--input-type=module', '--eval', code] : ['--eval', code]
}

export async function evaluateRuntime(
  runtime: RuntimeName,
  code: string,
  consumerDirectory: string
): Promise<void> {
  await runCommand({
    command: runtime,
    args: runtimeEvalArgs(runtime, code),
    cwd: consumerDirectory,
    timeoutMs: RUNTIME_TIMEOUT_MS
  })
}

/**
 * What checks a public specifier: importing a module, or for a stylesheet, which a bundler
 * imports but Node and Bun cannot, finding the file its export names, since resolving alone
 * succeeds for a file that was never shipped, or for a directory in its place.
 */
export function publicImportCheck(specifier: string): string {
  const quoted = JSON.stringify(specifier)
  if (!specifier.endsWith('.css')) return `await import(${quoted})`
  return [
    "const { statSync } = await import('node:fs')",
    "const { fileURLToPath } = await import('node:url')",
    `const target = statSync(fileURLToPath(import.meta.resolve(${quoted})), { throwIfNoEntry: false })`,
    `if (!target?.isFile()) throw new Error(${JSON.stringify(`${specifier} is not shipped as a file`)})`
  ].join('; ')
}

export async function verifyPublicImports(
  manifests: PackageManifest[],
  consumerDirectory: string,
  execute: typeof runCommand = runCommand
): Promise<void> {
  // The stdio server starts on import; the runtime assets module imports `?url` assets, which
  // only a Vite build resolves, and the plugin's Vite build test covers it instead. Cloud's
  // Cloudflare runtime imports `cloudflare:workers`, which only Workers resolve; CI bundles the
  // official Workers with it (`tools/ci/cloud-deploy/src/bundle.ts`).
  const skipped = new Set([
    '@open-pencil/mcp/stdio',
    '@open-pencil/core/runtime-assets/install',
    '@open-pencil/cloud/runtime/cloudflare',
    // A project's host page, which starts answering its editor when it loads.
    '@open-pencil/code-components/host/vue',
    '@open-pencil/code-components/host/react',
    '@open-pencil/code-components/host/start',
    // A framework's adapter, which imports the framework a project installs as an optional peer.
    '@open-pencil/code-components/frame/vue',
    '@open-pencil/code-components/frame/react',
    // The Vite plugin, which imports the Vite a project installs.
    '@open-pencil/code-components/vite'
  ])
  const specifiers = manifests
    .flatMap(concreteImportSpecifiers)
    .filter((specifier) => !skipped.has(specifier))
    .sort()

  const requests: CommandRequest[] = RUNTIMES.flatMap((runtime) =>
    specifiers.map((specifier) => ({
      command: runtime,
      args: runtimeEvalArgs(runtime, publicImportCheck(specifier)),
      cwd: consumerDirectory,
      timeoutMs: RUNTIME_TIMEOUT_MS
    }))
  )
  await runPackageChecks(requests, execute, IMPORT_CONCURRENCY)
}

export async function verifyRuntimeScenarios(
  scenarios: ReadonlyArray<{ code: string }>,
  consumerDirectory: string
): Promise<void> {
  for (const runtime of RUNTIMES) {
    for (const scenario of scenarios) {
      await evaluateRuntime(runtime, scenario.code, consumerDirectory)
    }
  }
}

/**
 * The flag each binary answers without starting. The Harness companion has no help: it answers
 * the version check the app runs before starting it.
 */
const BINARY_PROBES: Readonly<Record<string, string>> = { 'openpencil-harness': '--version' }

/** Every command the packages install, as npm names them. */
export function packageBinaries(manifests: PackageManifest[]): string[] {
  return manifests.flatMap((manifest) => Object.keys(packageBinTargets(manifest))).sort()
}

/**
 * Runs every installed command, so a published command that cannot load fails here; `env` adds
 * variables to a command's run by its name.
 */
export async function verifyPackageBinaries(
  manifests: PackageManifest[],
  consumerDirectory: string,
  execute: typeof runCommand = runCommand,
  env: Readonly<Record<string, NodeJS.ProcessEnv>> = {}
): Promise<void> {
  const binaryDirectory = join(consumerDirectory, 'node_modules', '.bin')
  const requests: CommandRequest[] = RUNTIMES.flatMap((runtime) =>
    packageBinaries(manifests).map((binary) => ({
      command: runtime,
      args: [join(binaryDirectory, binary), BINARY_PROBES[binary] ?? '--help'],
      cwd: consumerDirectory,
      env: binary in env ? { ...process.env, ...env[binary] } : undefined,
      timeoutMs: RUNTIME_TIMEOUT_MS
    }))
  )
  await runPackageChecks(requests, execute, IMPORT_CONCURRENCY)
}
