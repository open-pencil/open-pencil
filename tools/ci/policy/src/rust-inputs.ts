import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// The classify job runs before dependencies are installed, so this module uses only Node and Bun.

/**
 * Files outside the crates that the Rust jobs read: the toolchain and its configuration, the
 * scripts that run the checks, the native app's icons, the mutation check, the files crates compile
 * in or test against, and CI itself.
 */
const RUST_SHARED_INPUTS = [
  'Cargo.toml',
  'Cargo.lock',
  'rust-toolchain.toml',
  '.cargo/',
  'package.json',
  'assets/brand/',
  'tools/generate/brand/',
  'tools/dev/rust-mutants/',
  'tools/release/package-artifacts/src/wasm.ts',
  // The fig crate's tests open this fixture, and its model is generated from the Kiwi schema.
  'tests/fixtures/circle-text.fig',
  'packages/kiwi/src/fig/schema/fig.kiwi',
  '.github/workflows/ci.yml',
  '.github/actions/',
  'tools/ci/'
]

/** A crate an npm package builds to WebAssembly lives in that package's `crate/`. */
const PACKAGE_CRATE = /^(packages\/[^/]+)\/crate$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The member directories of the Cargo workspace in `Cargo.toml`. */
async function workspaceMembers(root: string): Promise<string[]> {
  const manifest: unknown = Bun.TOML.parse(await readFile(join(root, 'Cargo.toml'), 'utf8'))
  const workspace = isRecord(manifest) ? manifest.workspace : undefined
  const members = isRecord(workspace) ? workspace.members : undefined
  if (!Array.isArray(members)) throw new Error('Cargo.toml lists no workspace members')
  return members.filter((member) => typeof member === 'string')
}

/**
 * What the Rust crates and native app contract jobs are built from: every crate of the Cargo
 * workspace, and for a crate an npm package builds, that package's manifest, which holds its Rust
 * scripts, its `deny.toml`, and its build scripts, besides the files every Rust job shares.
 */
export async function rustInputs(root: string): Promise<string[]> {
  const inputs = new Set(RUST_SHARED_INPUTS)
  for (const member of await workspaceMembers(root)) {
    inputs.add(`${member}/`)
    const owner = PACKAGE_CRATE.exec(member)?.[1]
    if (!owner) continue
    inputs.add(`${owner}/package.json`)
    inputs.add(`${owner}/deny.toml`)
    inputs.add(`${owner}/scripts/`)
  }
  return [...inputs]
}
