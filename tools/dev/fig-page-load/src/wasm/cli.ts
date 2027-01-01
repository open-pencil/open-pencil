// Opens one page of a file with the Rust crates, built to WebAssembly, in a browser's worker, and
// prints each step's time and memory.
import { readFile } from 'node:fs/promises'

import { chromium, webkit, type Browser } from '@playwright/test'
import { defineCommand, runMain, type ArgsDef } from 'citty'
import { median } from 'es-toolkit/math'
import { camelCase } from 'es-toolkit/string'

import { readFigCanvas } from '@open-pencil/fig'
import { MINUTE_MS, withDeadline } from '@open-pencil/std/timing'

import { buildModule, buildWorker } from './build'
import type { Opening, Report } from './types'

const BROWSERS = { webkit, chromium }
const MEBIBYTE = 2 ** 20

/** How long one reading may take; the largest files take seconds. */
const READING_MS = 5 * MINUTE_MS

const ARGS = {
  file: { type: 'positional', required: true, description: '.fig file' },
  page: { type: 'string', default: '0', description: 'Page to read, counted from 0' },
  runs: { type: 'string', default: '3', description: 'Readings to take the median of' },
  browser: {
    type: 'enum',
    options: ['webkit', 'chromium'],
    default: 'webkit',
    description: 'Browser to read in'
  },
  level: {
    type: 'enum',
    options: ['z', 's', '2', '3'],
    default: 'z',
    description: 'Cargo optimization level of the module'
  },
  'free-layers': {
    type: 'boolean',
    default: false,
    description: "Free each part's layers once converted"
  },
  check: { type: 'boolean', default: false, description: 'Print digests of what was read' }
} as const satisfies ArgsDef

/** The names citty gives the options by: as declared, and in camel case. */
const KNOWN = new Set(Object.keys(ARGS).flatMap((name) => [name, camelCase(name)]))

/** The whole number an option holds, at least `least`. */
function wholeNumber(option: string, value: string, least: number): number {
  const number = Number(value)
  if (value.trim() && Number.isInteger(number) && number >= least) return number
  throw new Error(`--${option} takes a whole number, at least ${least}; got ${value}`)
}

/** Reads the page in a worker of a fresh tab. */
async function measure(browser: Browser, url: string, opening: Opening): Promise<Report> {
  const tab = await browser.newPage()
  try {
    await tab.goto(url)
    const report = await withDeadline(READING_MS, () =>
      tab.evaluate(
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
    )
    if (report.error) throw new Error(report.error)
    return report
  } finally {
    await tab.close()
  }
}

await runMain(
  defineCommand({
    meta: {
      name: 'benchmark:fig-wasm',
      description: "Time the Rust crates reading a page of a .fig file in a browser's worker"
    },
    args: ARGS,
    async run({ args }) {
      // citty ignores an option it does not know, so a mistyped one would measure something else.
      const unknown = Object.keys(args).find((name) => name !== '_' && !KNOWN.has(name))
      if (unknown) throw new Error(`There is no option --${unknown}`)
      const page = wholeNumber('page', args.page, 0)
      const runs = wholeNumber('runs', args.runs, 1)
      // The canvas alone, as a host passes it, so a file's images do not count towards the memory.
      const canvas = readFigCanvas(new Uint8Array(await readFile(args.file)))
      const [module, worker] = await Promise.all([buildModule(args.level), buildWorker()])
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
      const browser = await BROWSERS[args.browser].launch()
      try {
        const reports: Report[] = []
        for (let run = 0; run < runs; run++) {
          const opening = { page, check: args.check, keep: !args['free-layers'] }
          reports.push(await measure(browser, server.url.href, opening))
        }
        const megabytes = (bytes: number) => `${(bytes / MEBIBYTE).toFixed(0)} MB`.padStart(8)
        console.log(
          `\n${args.browser}, level ${args.level}, median of ${runs}; memory in use, most in use, and held`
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
    }
  })
)
