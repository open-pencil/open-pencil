import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { CharacterStyleOverride, HyperlinkTarget, StyleRun } from '@open-pencil/scene-graph'

import type { NoteLoss } from './fields'
import { guid, list, number, record, string } from './wire'

function readHyperlink(
  value: RuntimeValue | undefined,
  note: NoteLoss
): HyperlinkTarget | undefined {
  const link = record(value)
  if (!link) return undefined
  const url = string(link.url)
  if (url) {
    if (
      URL.canParse(url) &&
      ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(url).protocol)
    ) {
      return { type: 'URL', value: url }
    }
    note('unsupported-text-link')
    return undefined
  }
  const id = guid(link.guid)
  if (id && id !== '0:0' && id !== '4294967295:4294967295') note('unresolved-text-link-target')
  return undefined
}

function indexStyles(
  table: RuntimeValue | undefined,
  convertStyle: (entry: RuntimeMessage) => CharacterStyleOverride,
  layerLink: HyperlinkTarget | undefined,
  note: NoteLoss
) {
  // A null entry is ambiguous and must not be reinstated by a later row.
  const styles = new Map<number, CharacterStyleOverride | null>()
  for (const value of list(table)) {
    const entry = record(value),
      id = number(entry?.styleID)
    if (!entry || !id) continue
    const style = convertStyle(entry)
    const hyperlink = readHyperlink(entry.hyperlink, note) ?? layerLink
    if (hyperlink) style.hyperlink = hyperlink
    if (!Object.keys(style).length) continue
    const previous = styles.get(id)
    if (previous === undefined) styles.set(id, style)
    else if (previous !== null && !isEqual(previous, style)) {
      styles.set(id, null)
      note('ambiguous-text-style-id')
    }
  }
  return styles
}

/** Pixso's style array is indexed by UTF-16 code unit. Style 0 inherits the text layer. */
export function readTextRanges(
  layer: RuntimeMessage,
  text: string,
  convertStyle: (entry: RuntimeMessage) => CharacterStyleOverride,
  note: NoteLoss
): StyleRun[] {
  const layerLink = readHyperlink(layer.hyperlink, note)
  const whole: StyleRun[] =
    layerLink && text.length > 0
      ? [{ start: 0, length: text.length, style: { hyperlink: layerLink } }]
      : []
  const data = record(layer.textData)
  const ids = list(data?.characterStyleIDs)
  if (!ids.some((id) => id !== 0)) return whole
  if (ids.length !== text.length) {
    note('invalid-text-style-ranges')
    return whole
  }
  const styles = indexStyles(data?.styleOverrideTable, convertStyle, layerLink, note)
  const runs: StyleRun[] = []
  for (let start = 0; start < ids.length;) {
    const id = ids[start]
    let end = start + 1
    while (end < ids.length && ids[end] === id) end++
    const style = typeof id === 'number' ? styles.get(id) : undefined
    if (style) runs.push({ start, length: end - start, style })
    else {
      if (id !== 0 && style === undefined) note('unresolved-text-style-range')
      if (layerLink) runs.push({ start, length: end - start, style: { hyperlink: layerLink } })
    }
    start = end
  }
  return runs
}
