import { fileURLToPath } from 'node:url'

import { parseMarkdown } from 'comark'

import { openPencil } from '@open-pencil/cli/comark'

const DOCUMENT = new URL('./checkout.fig', import.meta.url)

/** The Markdown the page renders, as an author writes it. */
export const SOURCE = `::spec{doc="checkout" name="Checkout"}
::

The primary button's fill is :token{doc="checkout" name="color/primary"}:

::instance{doc="checkout" component="Button" Variant="Primary"}
::

::canvas{doc="checkout" node="Button" height="280"}
::
`

/** Parsed when the site builds, the document drawn with OpenPencil's engine in Node. */
export default {
  watch: ['./checkout.fig'],
  async load() {
    const tree = await parseMarkdown(SOURCE, {
      plugins: openPencil({
        // The page serves the file itself for the live canvas; see Example.vue.
        documents: { checkout: { path: fileURLToPath(DOCUMENT), url: 'checkout.fig' } }
      })
    })
    return { source: SOURCE, nodes: tree.nodes }
  }
}
