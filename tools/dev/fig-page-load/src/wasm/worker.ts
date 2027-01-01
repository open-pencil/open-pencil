import { errorMessage } from '@open-pencil/std/errors'

import type { Opening, Piece, Report, Step } from './types'

/** What `packages/scene-graph/crate/examples/wasm_timing.rs` exports. */
interface Exports extends WebAssembly.Exports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  run(
    pointer: number,
    length: number,
    page: number,
    check: boolean,
    keep: boolean,
    packed: number
  ): void
}

async function bytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetch(url)).arrayBuffer())
}

async function open({ page, check, keep, packed }: Opening): Promise<Report> {
  const [module, canvas] = await Promise.all([bytes('/module.wasm'), bytes('/canvas')])
  const steps: Step[] = []
  const loaded: { exports?: Exports } = {}
  const report = (pointer: number, length: number, value: number, live: number, peak: number) => {
    if (!loaded.exports) return
    const heap = loaded.exports.memory.buffer
    const name = new TextDecoder().decode(new Uint8Array(heap, pointer, length))
    steps.push({ name, value, live, peak, heap: heap.byteLength })
  }
  const take = (pointer: number, length: number) => {
    if (!loaded.exports) return
    const piece = new Uint8Array(loaded.exports.memory.buffer, pointer, length).slice()
    postMessage({ piece } satisfies Piece, { transfer: [piece.buffer] })
  }
  const { instance } = await WebAssembly.instantiate(module, {
    host: { now: () => performance.now(), report, take }
  })
  const exports = instance.exports as Exports
  loaded.exports = exports
  const pointer = exports.alloc(canvas.length)
  new Uint8Array(exports.memory.buffer).set(canvas, pointer)
  exports.run(pointer, canvas.length, page, check, keep, packed)
  return { steps }
}

addEventListener('message', (event: MessageEvent<Opening>) => {
  void open(event.data).then(
    (report) => postMessage(report),
    (error: unknown) => postMessage({ steps: [], error: errorMessage(error) } satisfies Report)
  )
})
