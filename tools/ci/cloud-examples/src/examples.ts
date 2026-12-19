import type { DocumentCredit } from '@open-pencil/cloud/contract'
import { buildDemoDocument } from '@open-pencil/demo-tools'
import { buildDemoBoard } from '@open-pencil/demo-tools/board'
import { BOARD_NAME } from '@open-pencil/demo-tools/board/names'
import { buildDemoDeck } from '@open-pencil/demo-tools/deck'
import { DECK_NAME } from '@open-pencil/demo-tools/deck/names'
import { buildDemoMotion } from '@open-pencil/demo-tools/motion'
import { MOTION_NAME } from '@open-pencil/demo-tools/motion/names'
import { buildKit } from '@open-pencil/kit-tools'
import { SHADCN_KIT } from '@open-pencil/kit-tools/shadcn'

/**
 * An example the gallery shows: its document's name there, what it is in a sentence or two (what
 * its page and search results say), and how to build its file.
 */
export type ExampleSource = {
  name: string
  description: string
  build(): Promise<Uint8Array>
  /**
   * The license it is shared under and the works it is made from, which its gallery page shows,
   * for an example built from others' work.
   */
  licensing?: { license: string; credits: readonly DocumentCredit[] }
  /**
   * The library its components are published as on each release's version, which any workspace
   * can use from the gallery; its ID stays the same across releases, as updates follow it.
   */
  library?: { libraryId: string }
}

/**
 * The examples the gallery publishes, each a document of its own under this name. The tour, the
 * board, the deck, and the motion file are built from their sources here and live only in the gallery, where the
 * app and the docs landing open them from. The shadcn/ui kit is also a library.
 */
export const EXAMPLES: ExampleSource[] = [
  {
    name: 'Welcome tour',
    description:
      'A tour of OpenPencil in eight chapters: components with slots, variants and controls, variable modes, live shaders, code export, and design lint.',
    build: buildDemoDocument
  },
  {
    name: BOARD_NAME,
    description:
      'A planning board: feature requests on stickies grouped by colour, and the flow that ships one, drawn in shapes and connectors.',
    build: buildDemoBoard
  },
  {
    name: DECK_NAME,
    description:
      'A launch talk for the tour’s music player: a live shader cover, the real player with working controls, covers in a slot, light and dark from one Theme, builds, transitions, and speaker notes.',
    build: buildDemoDeck
  },
  {
    name: MOTION_NAME,
    description:
      'Motion for a music app: phone screens, a landing hero, and an isometric stack of skewed screens on looping timelines, micro-interactions, shapes that morph, and Lottie animations brought in, recoloured, and exported.',
    build: buildDemoMotion,
    licensing: {
      license: 'Apache-2.0',
      credits: [
        {
          name: 'Lottie samples TwitterHeart and PinJump',
          author: 'Airbnb',
          url: 'https://github.com/airbnb/lottie-ios',
          license: 'Apache-2.0'
        }
      ]
    }
  },
  {
    name: 'shadcn/ui',
    description:
      'The shadcn/ui components, generated from their source: every variant and state, light and dark from one Theme, and blocks built of them. Use it as a library from any workspace.',
    build: () => buildKit(SHADCN_KIT),
    licensing: { license: SHADCN_KIT.license, credits: SHADCN_KIT.credits },
    library: { libraryId: 'shadcn-ui' }
  }
]
