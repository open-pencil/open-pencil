import type { Editor } from '@open-pencil/core'
import {
  SPEC_BLOCK_TYPES,
  specComponents,
  type SpecBlockType,
  type SpecInsertion
} from '@open-pencil/core/specs'

import type { MessagesOf } from '#vue/i18n'
import { fuzzySearch } from '#vue/shared/search/fuzzy'

type PanelMessages = MessagesOf<'panels'>

/** What a row of the `/` menu shows a glyph for: a block type, a divider, or a component. */
export type SpecInsertKind = SpecBlockType | 'rule' | 'instance' | 'node'

/** The sections of the `/` menu, in its order: block types, components, and layers to copy. */
export const SPEC_INSERT_SECTIONS = ['blocks', 'components', 'layers'] as const

export type SpecInsertSection = (typeof SPEC_INSERT_SECTIONS)[number]

/** Layers a node block copies from the menu: the page's frames and groups, as a page holds them. */
const EMBEDDED_TYPES: ReadonlySet<string> = new Set(['FRAME', 'GROUP'])

/** A row of the `/` menu: what it inserts, under its section. */
export interface SpecInsertOption {
  id: string
  kind: SpecInsertKind
  label: string
  section: SpecInsertSection
  /** Words that find the row besides its name, such as its Markdown or an English name. */
  keywords: readonly string[]
  insertion: SpecInsertion
}

/** Each block type's name, as the Block field and the `/` menu show it. */
export function specBlockTypeLabels(panels: PanelMessages): Record<SpecBlockType, string> {
  return {
    paragraph: panels.specParagraph,
    heading1: panels.specHeading({ level: 1 }),
    heading2: panels.specHeading({ level: 2 }),
    heading3: panels.specHeading({ level: 3 }),
    bulleted: panels.listBulleted,
    numbered: panels.listNumbered,
    todo: panels.specTodoList,
    quote: panels.specQuote,
    code: panels.specCodeBlock
  }
}

/** What else finds each block: its Markdown, and English names whatever the interface's language. */
const KEYWORDS: Readonly<Record<Exclude<SpecInsertKind, 'instance' | 'node'>, readonly string[]>> =
  {
    paragraph: ['paragraph', 'text', 'p'],
    heading1: ['heading 1', 'h1', '#', 'title'],
    heading2: ['heading 2', 'h2', '##'],
    heading3: ['heading 3', 'h3', '###'],
    bulleted: ['bulleted list', 'bullet', 'ul', '-'],
    numbered: ['numbered list', 'number', 'ol', '1.'],
    todo: ['to-do list', 'todo', 'task', 'checkbox', '[]'],
    quote: ['quote', 'blockquote', '>'],
    code: ['code block', 'code', 'pre', '```'],
    rule: ['divider', 'separator', 'line', 'hr', '---']
  }

/**
 * The rows of the `/` menu that `query` finds with the editor's fuzzy search: the block types
 * and a divider, then the document's components, each inserting an instance block.
 */
export function specInsertOptions(
  store: Editor,
  panels: PanelMessages,
  query: string
): SpecInsertOption[] {
  const labels = specBlockTypeLabels(panels)
  const blocks: SpecInsertOption[] = [
    ...SPEC_BLOCK_TYPES.map((type) => ({
      id: type,
      kind: type,
      label: labels[type],
      section: 'blocks' as const,
      keywords: KEYWORDS[type],
      insertion: { kind: 'block' as const, type }
    })),
    {
      id: 'rule',
      kind: 'rule',
      label: panels.specDivider,
      section: 'blocks',
      keywords: KEYWORDS.rule,
      insertion: { kind: 'rule' }
    }
  ]
  const components = specComponents(store.graph).map((component) => ({
    id: component.id,
    kind: 'instance' as const,
    label: component.name,
    section: 'components' as const,
    keywords: [],
    insertion: { kind: 'instance' as const, of: component.of }
  }))
  const layers = store.graph
    .getChildren(store.state.currentPageId)
    .filter((layer) => EMBEDDED_TYPES.has(layer.type))
    .map((layer) => ({
      id: layer.id,
      kind: 'node' as const,
      label: layer.name,
      section: 'layers' as const,
      keywords: [],
      insertion: { kind: 'node' as const, id: layer.id }
    }))
  const all = [...blocks, ...components, ...layers]
  const term = query.trim()
  // Best match first within each section, the sections in the menu's order.
  const found = term ? fuzzySearch(all, ['label', 'keywords'], term) : all
  return SPEC_INSERT_SECTIONS.flatMap((section) =>
    found.filter((option) => option.section === section)
  )
}

/** The keys the open `/` menu takes from the text: Enter and Tab pick, the arrows highlight. */
const PICK_KEYS: ReadonlySet<string> = new Set(['Enter', 'Tab'])
const HIGHLIGHT_STEPS: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 }

/**
 * Whether the open `/` menu takes a key: the arrows move its highlight, Enter or Tab inserts the
 * option highlighted, and Escape closes it, typing going on. Any other key is the text's, which
 * changes what the menu offers, so the highlight goes back to the first option.
 */
export function createSpecInsertKeys(store: Editor, panels: () => PanelMessages) {
  return function specInsertTakes(e: KeyboardEvent): boolean {
    const menu = store.state.specInsertMenu
    if (!menu) return false
    const query = store.specInsertQuery()
    if (query === null) {
      store.closeSpecInsertMenu()
      return false
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false
    if (e.code === 'Escape') {
      store.closeSpecInsertMenu()
      return true
    }
    const options = specInsertOptions(store, panels(), query)
    const step = HIGHLIGHT_STEPS[e.code]
    if (step && options.length > 0 && !e.shiftKey) {
      const count = options.length
      // The list may have shrunk under the highlight, as an undo can shrink it.
      const current = Math.min(menu.highlighted, count - 1)
      store.highlightSpecInsertOption((current + step + count) % count)
      return true
    }
    if (PICK_KEYS.has(e.code) && !e.shiftKey) {
      const option = options.at(Math.min(menu.highlighted, options.length - 1))
      if (!option) {
        // Nothing matches: the key is the text's, and the menu stays shut.
        store.closeSpecInsertMenu()
        return false
      }
      void store.insertSpecBlockAtSlash(option.insertion)
      return true
    }
    store.highlightSpecInsertOption(0)
    return false
  }
}
