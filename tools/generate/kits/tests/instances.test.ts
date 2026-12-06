import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'

import { kitInstancesPlugin } from '#kits/react/instances'
import { createServer, normalizePath } from 'vite'

test('wraps kit imports resolved by Vite when the source paths use the host separators', async () => {
  const component = fileURLToPath(import.meta.resolve('#kits/react/instance'))
  const importer = normalizePath(fileURLToPath(import.meta.resolve('#kits/react/worker')))
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    plugins: [
      kitInstancesPlugin({
        modules: { button: component },
        exports: { button: ['markInstance'] },
        instances: fileURLToPath(import.meta.resolve('#kits/shadcn/variants')),
        attributes: { instance: 'data-instance', variant: 'data-variant' }
      })
    ]
  })

  try {
    const resolved = await server.environments.ssr.pluginContainer.resolveId('./instance', importer)
    expect(resolved?.id).toBe('\0kit-instance:button')
  } finally {
    await server.close()
  }
})
