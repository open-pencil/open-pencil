import { DEADLINE_MS } from '@open-pencil/std/timing'

import { HTMLEngine } from './engine'

/**
 * Where the engine's module (`html-engine.wasm`) loads from. By default it is read beside this
 * package, as Node and Bun resolve it; a host that serves it elsewhere, such as a bundled app,
 * points here instead.
 */
export type HTMLEngineLocator = () => string

let locator: HTMLEngineLocator = () =>
  import.meta.resolve('@open-pencil/html-engine/wasm/html-engine.wasm')

let compiling: Promise<WebAssembly.Module> | null = null
let loading: Promise<HTMLEngine> | null = null

/**
 * How long a remote module may take to arrive, so a request that never settles cannot hold every
 * later load waiting on it; a failed load is retried by the next caller.
 */
const MODULE_LOAD_TIMEOUT_MS = DEADLINE_MS.transfer

/** Points the engine at the host's copy of its module. Call before the first `loadHTMLEngine`. */
export function setHTMLEngineLocator(locate: HTMLEngineLocator): void {
  locator = locate
  compiling = null
  loading = null
}

async function readModule(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith('file:')) {
    const response = await fetch(url, { signal: AbortSignal.timeout(MODULE_LOAD_TIMEOUT_MS) })
    if (!response.ok)
      throw new Error(`html-engine.wasm failed to load from ${url}: ${response.status}`)
    return response.arrayBuffer()
  }
  const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
  const file = await readFile(new URL(url)).catch((error: unknown) => {
    throw new Error(
      `html-engine.wasm is missing at ${url}; build it with bun run build in packages/html-engine`,
      { cause: error }
    )
  })
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
}

/** The engine's module, read and compiled once; a failed load is retried by the next caller. */
function compileModule(): Promise<WebAssembly.Module> {
  if (compiling) return compiling
  const compile = readModule(locator()).then((bytes) => WebAssembly.compile(bytes))
  compiling = compile
  compile.catch(() => {
    if (compiling === compile) compiling = null
  })
  return compile
}

/** The engine, loaded once; a failed load is retried by the next caller. */
export function loadHTMLEngine(): Promise<HTMLEngine> {
  if (loading) return loading
  const load = compileModule().then((module) => HTMLEngine.instantiate(module))
  loading = load
  load.catch(() => {
    if (loading === load) loading = null
  })
  return load
}

/**
 * An engine of the caller's own, from the module `loadHTMLEngine` loads, so its synchronous
 * layouts never find the shared engine reading another document (`HTMLEngine.layoutSync`).
 */
export async function createHTMLEngine(): Promise<HTMLEngine> {
  return HTMLEngine.instantiate(await compileModule())
}
