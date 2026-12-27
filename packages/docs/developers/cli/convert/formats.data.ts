import { BUILTIN_IO_FORMATS } from '@open-pencil/core/io'
import { headlessHTMLReader } from '@open-pencil/core/io/formats/html/import'

export interface ConvertFormat {
  label: string
  extensions: string[]
  /** `openpencil` reads it: it can be converted or exported from. */
  reads: boolean
  /** `openpencil convert` writes it as an editable document. */
  writes: boolean
  /** `openpencil export` produces it. */
  exports: boolean
}

declare const data: ConvertFormat[]
export { data }

/**
 * The CLI's formats, read from the same adapters its registry holds (`cliIO` in
 * `packages/cli/src/headless.ts`), so the table cannot drift from what the command accepts.
 * An id listed twice, such as HTML's reader and exporter, is one row.
 */
export default {
  load(): ConvertFormat[] {
    const rows = new Map<string, ConvertFormat>()
    for (const format of [...BUILTIN_IO_FORMATS, headlessHTMLReader]) {
      const { support } = format
      const row = rows.get(format.id) ?? {
        label: format.label,
        extensions: [],
        reads: false,
        writes: false,
        exports: false
      }
      for (const extension of format.extensions) {
        if (!row.extensions.includes(extension)) row.extensions.push(extension)
      }
      row.reads ||= Boolean(support.readDocument)
      row.writes ||= Boolean(support.writeDocument)
      row.exports ||= Boolean(
        support.exportDocument ||
        support.exportPage ||
        support.exportSelection ||
        support.exportNode
      )
      rows.set(format.id, row)
    }
    return [...rows.values()]
  }
}
