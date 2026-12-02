import type { Editor } from '@open-pencil/core'
import {
  SPEC_BLOCK_TYPES,
  specComponents,
  type SpecBlockType,
  type SpecInsertion
} from '@open-pencil/core/specs'

import type { MessagesOf } from '#vue/i18n'

type PanelMessages = MessagesOf<'panels'>

/** What a row of the `/` menu shows a glyph for: a block type, a divider, or a component. */
export type SpecInsertKind = SpecBlockType | 'rule' | 'instance'

/** A row of the `/` menu: what it inserts, under its section. */
export interface SpecInsertOption {
  id: string
  kind: SpecInsertKind
  label: string
  section: 'blocks' | 'components'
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

/** Whether `query` picks a row: it is in the row's name, or in its kind, such as `heading2`. */
function matches(option: SpecInsertOption, query: string): boolean {
  const words = query.trim().toLowerCase()
  return option.label.toLowerCase().includes(words) || option.kind.toLowerCase().includes(words)
}

/**
 * The rows of the `/` menu that `query` picks: the block types and a divider, then the
 * document's components, each inserting an instance block.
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
      insertion: { kind: 'block' as const, type }
    })),
    {
      id: 'rule',
      kind: 'rule',
      label: panels.specDivider,
      section: 'blocks',
      insertion: { kind: 'rule' }
    }
  ]
  const components = specComponents(store.graph).map((component) => ({
    id: component.id,
    kind: 'instance' as const,
    label: component.name,
    section: 'components' as const,
    insertion: { kind: 'instance' as const, of: component.of }
  }))
  return [...blocks, ...components].filter((option) => matches(option, query))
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
      store.highlightSpecInsertOption((menu.highlighted + step + count) % count)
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
