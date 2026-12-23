import { Instance } from '@open-pencil/design-jsx'

import { panelTabs } from '../chrome'
import { layoutChapter, type Chapter, type ChapterContext } from './chapter'
import { CHAPTERS } from './names'
import type { Player } from './slots'

/** Code: the player once more, for the Code tab to read. */
export function createCodeChapter(context: ChapterContext, player: Player): Promise<Chapter> {
  return layoutChapter(context, {
    chapter: CHAPTERS.code,
    heading: {
      title: 'It is code, too.',
      subtitle:
        'Anything on the canvas reads as Vue, React, or HTML, styled with CSS, Tailwind, or Tailwind Variants. Instances are components, controls are Reka UI or Radix, variables are tokens, and timelines play as CSS keyframes or Motion.'
    },
    subject: Instance({ of: player.id }),
    tip: {
      step: 6,
      title: 'Open the Code tab',
      body: 'Select the player and switch the panel from Design to Code, then choose a framework and a styling. Agents get the same code from the export_code tool, and the CLI from openpencil export -f vue or -f react.',
      where: panelTabs(context.theme, 'Code')
    }
  })
}
