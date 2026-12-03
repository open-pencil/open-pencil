import type { Component } from 'vue'
import IconCodeXML from '~icons/lucide/code-xml'
import IconComponent from '~icons/lucide/diamond'
import IconHeading1 from '~icons/lucide/heading-1'
import IconHeading2 from '~icons/lucide/heading-2'
import IconHeading3 from '~icons/lucide/heading-3'
import IconList from '~icons/lucide/list'
import IconListOrdered from '~icons/lucide/list-ordered'
import IconListTodo from '~icons/lucide/list-todo'
import IconMinus from '~icons/lucide/minus'
import IconPilcrow from '~icons/lucide/pilcrow'
import IconTable from '~icons/lucide/table-2'
import IconTextQuote from '~icons/lucide/text-quote'
import IconVariable from '~icons/lucide/variable'

import type { SpecInsertKind } from '@open-pencil/vue/canvas/text-edit'

/** The glyph each kind of spec block shows beside its name, in the Block field and the `/` menu. */
export const SPEC_BLOCK_ICONS: Record<SpecInsertKind, Component> = {
  paragraph: IconPilcrow,
  heading1: IconHeading1,
  heading2: IconHeading2,
  heading3: IconHeading3,
  bulleted: IconList,
  numbered: IconListOrdered,
  todo: IconListTodo,
  quote: IconTextQuote,
  code: IconCodeXML,
  rule: IconMinus,
  instance: IconComponent,
  tokens: IconTable,
  token: IconVariable
}
