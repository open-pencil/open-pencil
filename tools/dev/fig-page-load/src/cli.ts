import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'

import { median } from 'es-toolkit/math'

import { createFigDocumentSession } from '@open-pencil/fig'
import { loadFigDataDecompressor } from '@open-pencil/kiwi/fig/container'

interface PageTiming {
  name: string
  nodes: number
  ms: number[]
}

interface FileTiming {
  file: string
  openMs: number[]
  pages: PageTiming[]
  /** Records the reader skipped and reported over every run, which should match between builds. */
  skipped: number
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'string', default: '5' }, json: { type: 'string' } }
})
if (positionals.length === 0) {
  console.error('Usage: bun tools/dev/fig-page-load/src/cli.ts FILE.fig... [--runs N] [--json OUT]')
  process.exit(1)
}
const runs = Number(values.runs)
if (!Number.isInteger(runs) || runs < 1) {
  console.error(`--runs takes a whole number of runs, at least 1; got ${values.runs}`)
  process.exit(1)
}

/** Opens the file with no page loaded, then loads its pages one at a time in saved order. */
function measure(bytes: Uint8Array, timing: FileTiming): void {
  const buffer = bytes.slice().buffer
  let start = performance.now()
  // The reader skips what it cannot resolve and reports it, as it does in the editor.
  const skip = () => {
    timing.skipped++
  }
  const session = createFigDocumentSession(buffer, {
    derivedBounds: true,
    onUnresolvedProperty: skip,
    onUnresolvedAssignment: skip,
    onUnresolvedBinding: skip,
    onUnsupportedVariableExpression: skip,
    onMissingComponent: skip,
    onCyclicComponent: skip,
    onMissingSlotContent: skip,
    onUnsupportedVariableType: skip
  })
  timing.openMs.push(performance.now() - start)
  const pages = session.pages.filter((page) => !page.internalOnly)
  pages.forEach((page, index) => {
    const before = session.graph.nodes.size
    start = performance.now()
    session.loadPage(page.id)
    const ms = performance.now() - start
    const timed = (timing.pages[index] ??= {
      name: page.name,
      nodes: session.graph.nodes.size - before,
      ms: []
    })
    timed.ms.push(ms)
  })
}

await loadFigDataDecompressor()
const results: FileTiming[] = []
for (const file of positionals) {
  const bytes = new Uint8Array(await readFile(file))
  const timing: FileTiming = { file: basename(file), openMs: [], pages: [], skipped: 0 }
  for (let run = 0; run < runs; run++) measure(bytes, timing)
  results.push(timing)
  const total = median(
    Array.from({ length: runs }, (_, run) =>
      timing.pages.reduce((sum, page) => sum + (page.ms[run] ?? 0), 0)
    )
  )
  console.log(
    `\n${timing.file}: open ${median(timing.openMs).toFixed(0)} ms, pages ${total.toFixed(0)} ms (median of ${runs}), ${timing.skipped / runs} records skipped`
  )
  for (const page of timing.pages) {
    console.log(
      `${median(page.ms).toFixed(0).padStart(7)} ms ${String(page.nodes).padStart(7)} nodes  ${page.name}`
    )
  }
}
if (values.json) await writeFile(values.json, JSON.stringify(results, null, 2))
