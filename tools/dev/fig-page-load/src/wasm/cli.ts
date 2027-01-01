// Opens one page of a file with the Rust crates, built to WebAssembly, in a browser's worker, and
// prints each step's time and memory.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

import { chromium, webkit, type Browser } from '@playwright/test'
import { median } from 'es-toolkit/math'
import { unzipSync } from 'fflate'

import { buildModule, buildWorker } from './build'
import type { Opening, Report } from './types'

const USAGE =
  'Usage: bun run benchmark:fig-wasm FILE.fig [--page N] [--runs N] [--browser webkit|chromium] ' +
  '[--level z|s|2|3] [--free-layers] [--check]'
const BROWSERS = { webkit, chromium }
const MEBIBYTE = 2 ** 20

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    page: { type: 'string', default: '0' },
    runs: { type: 'string', default: '3' },
    browser: { type: 'string', default: 'webkit' },
    level: { type: 'string', default: 'z' },
    'free-layers': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false }
  }
})
const [file] = positionals
const page = Number(values.page)
const runs = Number(values.runs)
const engine = values.browser === 'chromium' || values.browser === 'webkit' ? values.browser : null
if (
  !file ||
  !engine ||
  !Number.isInteger(page) ||
  page < 0 ||
  !Number.isInteger(runs) ||
  runs < 1
) {
  console.error(USAGE)
  process.exit(1)
}

/** The canvas alone, as a host passes it, so a file's images do not count towards the memory. */
function canvasOf(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return bytes
  const entries = unzipSync(bytes, { filter: ({ name }) => name === 'canvas.fig' })
  const canvas = entries['canvas.fig']
  if (!canvas) throw new Error('The file has no canvas.fig')
  return canvas
}

/** Reads the page in a worker of a fresh tab. */
async function measure(browser: Browser, url: string, opening: Opening): Promise<Report> {
  const tab = await browser.newPage()
  try {
    await tab.goto(url)
    const report = await tab.evaluate(
      (asked) =>
        new Promise<Report>((resolve, reject) => {
          const worker = new Worker('/worker.js')
          worker.onmessage = (event: MessageEvent<Report>) => resolve(event.data)
          worker.onerror = (event) => reject(new Error(event.message))
          // A worker takes no target origin, unlike a window.
          // oxlint-disable-next-line unicorn/require-post-message-target-origin
          worker.postMessage(asked)
        }),
      opening
    )
    if (report.error) throw new Error(report.error)
    return report
  } finally {
    await tab.close()
  }
}

const canvas = canvasOf(await readFile(file))
const [module, worker] = await Promise.all([buildModule(values.level), buildWorker()])
const served: Record<string, [BodyInit, string]> = {
  '/': ['<!doctype html>', 'text/html'],
  '/worker.js': [worker, 'text/javascript'],
  '/module.wasm': [new Blob([new Uint8Array(module)]), 'application/wasm'],
  '/canvas': [new Blob([new Uint8Array(canvas)]), 'application/octet-stream']
}
const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(request) {
    const found = served[new URL(request.url).pathname]
    if (!found) return new Response(null, { status: 404 })
    return new Response(found[0], { headers: { 'content-type': found[1] } })
  }
})
const browser = await BROWSERS[engine].launch()
try {
  const reports: Report[] = []
  for (let run = 0; run < runs; run++) {
    const opening = { page, check: values.check, keep: !values['free-layers'] }
    reports.push(await measure(browser, server.url.href, opening))
  }
  const megabytes = (bytes: number) => `${(bytes / MEBIBYTE).toFixed(0)} MB`.padStart(8)
  console.log(
    `\n${engine}, level ${values.level}, median of ${runs}; memory in use, most in use, and held`
  )
  for (const [at, step] of reports[0]?.steps.entries() ?? []) {
    const value = median(reports.map(({ steps }) => steps[at]?.value ?? 0))
    console.log(
      `${step.name.padEnd(28)} ${value.toFixed(0).padStart(10)} ${megabytes(step.live)} ${megabytes(step.peak)} ${megabytes(step.heap)}`
    )
  }
} finally {
  await browser.close()
  await server.stop(true)
}
