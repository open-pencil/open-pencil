const ROOT_DOCS = new Set([
  'README.md',
  'CONTRIBUTING.md',
  'MAINTAINING.md',
  'AGENTS.md',
  'CHANGELOG.md',
  'LICENSE'
])
const DOC_ASSET = /\.(?:md|png|jpe?g|gif|webp|svg|ico|pdf|woff2?|ttf)$/i

/**
 * `code` runs the full suites, and `cloud` adds the Cloud suites when a change reaches what the
 * Cloud package is built from. `verified`: a merge queue commit whose exact tree already passed its
 * pull request's CI.
 */
export type ChangeScope = 'docs' | 'code' | 'cloud' | 'verified'

/**
 * Routes a change by its paths. `cloudInputs` lists what the Cloud suites depend on (`cloudInputs`
 * in `cloud-inputs.ts`), or is `'all'` when that list couldn't be read; a change that touches none
 * of them skips those suites.
 */
export function classifyPaths(
  paths: readonly string[],
  cloudInputs: readonly string[] | 'all'
): Exclude<ChangeScope, 'verified'> {
  // An empty or unknown diff runs everything.
  if (paths.length === 0) return 'cloud'
  if (isDocumentation(paths)) return 'docs'
  if (cloudInputs === 'all') return 'cloud'
  return paths.some((path) => touchesInput(path, cloudInputs)) ? 'cloud' : 'code'
}

/** Configuration Rust tools read, wherever it is: lints, formatting, and dependency policy. */
const RUST_CONFIG = new Set([
  'Cargo.toml',
  'clippy.toml',
  '.clippy.toml',
  'rustfmt.toml',
  '.rustfmt.toml',
  'deny.toml',
  'about.toml'
])

/**
 * Whether a change reaches what the Rust crates and native app contract jobs are built from
 * (`rustInputs` in `rust-inputs.ts`). Any Rust source, Cargo manifest, or Rust tool configuration
 * counts wherever it is, an empty diff runs them, and so does a list of inputs that couldn't be
 * read.
 */
export function touchesRust(
  paths: readonly string[],
  rustInputs: readonly string[] | 'all'
): boolean {
  if (paths.length === 0 || rustInputs === 'all') return true
  return paths.some(
    (path) =>
      path.endsWith('.rs') ||
      RUST_CONFIG.has(path.slice(path.lastIndexOf('/') + 1)) ||
      touchesInput(path, rustInputs)
  )
}

/** An input ending in `/` is a directory and covers everything below it; any other is one file. */
function touchesInput(path: string, inputs: readonly string[]): boolean {
  return inputs.some((input) => (input.endsWith('/') ? path.startsWith(input) : path === input))
}

/** Root docs, changelog fragments, package READMEs, and every AGENTS.md guide are docs-only; unknown paths, executable docs, and runtime prompt Markdown require the code checks. */
function isDocumentation(paths: readonly string[]): boolean {
  return paths.every((path) => {
    if (ROOT_DOCS.has(path) || /^packages\/[^/]+\/README\.md$/.test(path)) return true
    if (/(?:^|\/)AGENTS\.md$/.test(path)) return true
    if (path.startsWith('packages/docs/')) return DOC_ASSET.test(path)
    if (path.startsWith('openspec/')) return path.endsWith('.md')
    if (path.startsWith('changes/')) return path.endsWith('.md')
    if (path.startsWith('skills/')) return path.endsWith('.md') || path.endsWith('/LICENSE.txt')
    return false
  })
}

export const CODE_JOBS = [
  'source-quality',
  'package-quality',
  'repository-quality',
  'storybook',
  'unit-tests',
  'feedback-tests'
] as const
/** Code jobs that run only when a change reaches the Rust inputs (`touchesRust`). */
export const RUST_JOBS = ['native-test-contracts', 'rust-crates'] as const
export const CLOUD_JOBS = ['cloud-tests', 'cloud-storage'] as const
export const DOCS_JOB = 'documentation'
export const ALWAYS_JOBS = ['commit-messages'] as const
/** The jobs each scope runs besides `ALWAYS_JOBS`; a verified tree runs none of them. */
const SELECTED_JOBS = new Map<string, readonly string[]>([
  ['docs', [DOCS_JOB]],
  ['code', CODE_JOBS],
  ['cloud', [...CODE_JOBS, ...CLOUD_JOBS]],
  ['verified', []]
] satisfies [ChangeScope, readonly string[]][])

type JobResult = 'success' | 'failure' | 'cancelled' | 'skipped'
export interface JobStatus {
  result: JobResult
  outputs?: Record<string, string>
}

/** The sole required gate accepts only the successful checks selected by successful detection. */
export function gateErrors(needs: Partial<Record<string, JobStatus>>): string[] {
  const detection = needs.changes
  if (detection?.result !== 'success') return ['Change detection did not succeed']
  const scope = detection.outputs?.scope
  const selected = scope ? SELECTED_JOBS.get(scope) : undefined
  if (!selected) return ['Invalid or missing change scope']
  const runsCode = scope === 'code' || scope === 'cloud'
  const rust = detection.outputs?.rust
  if (runsCode && rust !== 'true' && rust !== 'false') return ['Invalid or missing Rust routing']
  const required: readonly string[] = [
    ...ALWAYS_JOBS,
    ...selected,
    ...(runsCode && rust === 'true' ? RUST_JOBS : [])
  ]
  const excluded = [...CODE_JOBS, ...RUST_JOBS, ...CLOUD_JOBS, DOCS_JOB].filter(
    (job) => !required.includes(job)
  )
  const errors = required
    .filter((job) => needs[job]?.result !== 'success')
    .map((job) => `${job} did not succeed`)
  // Unexpected execution is also a policy failure: docs must not run the full suites, code that
  // doesn't reach Cloud or Rust skips their jobs, and a verified tree runs nothing it already
  // passed.
  for (const job of excluded) {
    if (needs[job]?.result !== 'skipped') errors.push(`${job} was not skipped for ${scope} routing`)
  }
  return errors
}
