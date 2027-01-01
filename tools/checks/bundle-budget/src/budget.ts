import * as v from 'valibot'

/**
 * What the editor's views load statically, gzipped: the bulk of startup, not all of it, as the
 * boot code before them and any dynamic import at startup are left out. Raise it only for a
 * deliberate cost, in round steps. It measured 3401 KiB when frame headers and playing a frame in
 * place were added (#3007) and 3500 once previews matched the canvas's boxes (#3226), so 3600 leaves
 * room for the next few features.
 */
export const STARTUP_BUDGET_KIB = 3600
export const STARTUP_ENTRY = 'src/views/editor.ts'

const manifestSchema = v.record(
  v.string(),
  v.object({ file: v.string(), imports: v.optional(v.array(v.string())) })
)

export type Manifest = v.InferOutput<typeof manifestSchema>

export function parseManifest(text: string): Manifest {
  const result = v.safeParse(v.pipe(v.string(), v.parseJson(), manifestSchema), text)
  if (!result.success) throw new Error(`Invalid Vite manifest: ${result.issues[0].message}`)
  return result.output
}

/** The files `entry` loads statically, which all arrive before it runs. */
export function staticFiles(manifest: Manifest, entry: string): string[] {
  const seen = new Set<string>()
  const visit = (key: string) => {
    if (seen.has(key)) return
    const chunk = manifest[key]
    if (!chunk) throw new Error(`The Vite manifest has no ${key}`)
    seen.add(key)
    chunk.imports?.forEach(visit)
  }
  visit(entry)
  return [...seen].flatMap((key) => manifest[key]?.file ?? [])
}
