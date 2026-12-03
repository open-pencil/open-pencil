import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** The document widget's source: its page, and the script the page names. */
const WIDGET_SOURCE = 'packages/cloud/src/widget'

/**
 * The widget as a Cloud server serves it to MCP clients: one HTML document with its script inside,
 * since an app renders a widget from the text it reads and loads nothing else by default.
 */
export const CLOUD_MCP_WIDGET_PATH = 'packages/cloud/src/server/mcp/document-widget.json'

const SCRIPT_TAG = '<script type="module" src="./main.ts"></script>'

/** The page with its script bundled into it. */
export async function renderCloudMCPWidget(root: string): Promise<string> {
  const source = join(root, WIDGET_SOURCE)
  const page = await readFile(join(source, 'index.html'), 'utf8')
  if (!page.includes(SCRIPT_TAG)) throw new Error(`The widget page does not load ${SCRIPT_TAG}`)
  const built = await Bun.build({
    entrypoints: [join(source, 'main.ts')],
    target: 'browser',
    minify: true
  })
  const [script] = built.outputs
  if (!built.success || !script) {
    throw new Error(built.logs.map((log) => log.message).join('\n') || 'The widget did not build')
  }
  // A script inside the page ends at the first `</script`, wherever it stands.
  const code = (await script.text()).replaceAll('</script', '<\\/script')
  const html = page.replace(SCRIPT_TAG, () => `<script type="module">${code}</script>`)
  return `${JSON.stringify({ html }, null, 2)}\n`
}

export async function writeCloudMCPWidget(root: string): Promise<void> {
  const target = join(root, CLOUD_MCP_WIDGET_PATH)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, await renderCloudMCPWidget(root))
}
