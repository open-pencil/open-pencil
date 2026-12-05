import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * The document widget as a Cloud server serves it to MCP clients: its page (`pages/widget.html`)
 * as `bun run build:widget` builds it, one HTML document with everything inside.
 */
export const CLOUD_MCP_WIDGET_PATH = 'packages/cloud/src/server/mcp/document-widget.json'

/** Where `vite build --mode widget` writes the page. */
const BUILT_WIDGET = 'dist-widget/pages/widget.html'

export async function writeCloudMCPWidget(root: string): Promise<void> {
  const build = Bun.spawn(['bun', 'run', 'build:widget'], {
    cwd: root,
    stdout: 'inherit',
    stderr: 'inherit'
  })
  if ((await build.exited) !== 0) throw new Error('The widget did not build (bun run build:widget)')
  const html = await readFile(join(root, BUILT_WIDGET), 'utf8')
  const target = join(root, CLOUD_MCP_WIDGET_PATH)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, `${JSON.stringify({ html }, null, 2)}\n`)
}
