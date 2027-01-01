import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

const TARGET = 'wasm32-unknown-unknown'
const EXAMPLE = 'wasm_timing'

/** Builds the timing module at a Cargo optimization level, without the Binaryen pass modules ship with. */
export async function buildModule(level: string): Promise<Uint8Array> {
  const root = await resolveWorkspaceRoot(process.cwd())
  const target = join(root, 'target', 'wasm-timing')
  const cargo = Bun.spawn(
    [
      'cargo',
      'build',
      '--package',
      'open-pencil-scene-graph',
      '--example',
      EXAMPLE,
      '--profile',
      'wasm',
      '--target',
      TARGET,
      '--target-dir',
      target,
      '--locked'
    ],
    {
      cwd: root,
      stdout: 'inherit',
      stderr: 'inherit',
      env: { ...process.env, CARGO_PROFILE_WASM_OPT_LEVEL: level }
    }
  )
  if ((await cargo.exited) !== 0) throw new Error('The timing module did not build')
  return readFile(join(target, TARGET, 'wasm', 'examples', `${EXAMPLE}.wasm`))
}

/** One of the scripts beside this, for a browser. */
export async function buildScript(name: 'page' | 'worker'): Promise<string> {
  const { outputs } = await Bun.build({
    entrypoints: [fileURLToPath(new URL(`${name}.ts`, import.meta.url))],
    target: 'browser'
  })
  const [script] = outputs
  if (!script) throw new Error(`The ${name} script did not build`)
  return script.text()
}
