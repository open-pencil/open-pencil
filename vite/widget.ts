import type { Plugin } from 'vite'

/** The namespaces of messages the widget shows. */
const WIDGET_MESSAGES = ['cloud/widget']
/** A locale's translations in the Vue package, which the i18n store loads when it is chosen. */
const LOCALE_INDEX = /\/packages\/vue\/src\/i18n\/locales\/[a-z-]+\/index\.ts$/

/**
 * The MCP document widget is one HTML document with everything inside (`--mode widget`), so it
 * carries every locale the i18n store could load. Each brings only the namespaces the widget
 * shows rather than the whole interface's translations.
 */
export function widgetLocalesPlugin(): Plugin {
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
