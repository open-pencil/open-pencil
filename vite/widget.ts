import { join } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import IconsResolver from 'unplugin-icons/resolver'
import Icons from 'unplugin-icons/vite'
import Components from 'unplugin-vue-components/vite'
import { build, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

import { viteBuildTarget } from '../src/app/shell/support/baseline.ts'
import { createOpenPencilAliases } from './aliases.ts'

/** The widget's page, which loads `src/widget/main.ts`. */
const WIDGET_PAGE = 'pages/widget.html'
/** The namespaces of messages the widget shows. */
const WIDGET_MESSAGES = ['cloud/widget']
/** A locale's translations in the Vue package, which the i18n store loads when it is chosen. */
const LOCALE_INDEX = /\/packages\/vue\/src\/i18n\/locales\/[a-z-]+\/index\.ts$/

/**
 * The widget carries every locale the i18n store could load, so each brings only the namespaces
 * the widget shows rather than the whole interface's translations.
 */
function widgetLocalesPlugin(): Plugin {
  return {
    name: 'open-pencil-widget-locales',
    load: {
      filter: { id: LOCALE_INDEX },
      handler() {
        const imports = WIDGET_MESSAGES.map(
          (name, index) => `import m${index} from './${name}.json'`
        )
        const entries = WIDGET_MESSAGES.map((name, index) => `${JSON.stringify(name)}: m${index}`)
        return `${imports.join('\n')}\nexport default { ${entries.join(', ')} }\n`
      }
    }
  }
}

/**
 * The document widget (`pages/widget.html`) as one HTML document with its script and styles
 * inside, which a Cloud server serves to MCP Apps clients as the widget's resource: an app renders
 * a widget from the text it reads and loads nothing else by default.
 */
export async function buildDocumentWidget(root: string): Promise<string> {
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'warn',
    resolve: { alias: createOpenPencilAliases(root) },
    plugins: [
      tailwindcss(),
      Icons({ compiler: 'vue3' }),
      Components({ dirs: [], resolvers: [IconsResolver({ prefix: 'icon' })] }),
      vue(),
      widgetLocalesPlugin(),
      viteSingleFile()
    ],
    build: {
      write: false,
      target: viteBuildTarget(),
      rolldownOptions: { input: join(root, WIDGET_PAGE) }
    }
  })
  const outputs = [result].flat().flatMap((output) => ('output' in output ? output.output : []))
  const page = outputs.find((file) => file.fileName === WIDGET_PAGE)
  if (page?.type !== 'asset') throw new Error(`The widget build has no ${WIDGET_PAGE}`)
  return typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source)
}
