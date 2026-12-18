import { setPageBackgrounds } from '@open-pencil/core/figma-api'
import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { prepareGraphFonts } from '@open-pencil/core/text'
import type { TreeNode } from '@open-pencil/design-jsx'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { motionTimeline } from '@open-pencil/scene-graph/motion'
import { setDocumentThumbnail } from '@open-pencil/scene-graph/thumbnail'

import { withMeasuredText, withMeasuringRenderer } from '../build'
import { renderTree } from '../document/icons'
import { exportedLottie, placeLottie, readSample, recolour, SAMPLES } from './lottie'
import { MOTION_ANIMATIONS, MOTION_PAGE, MOTION_SCENES } from './names'
import { LUMEN } from './palette'
import { concerts } from './screens/concerts'
import { handoff } from './screens/handoff'
import { interactions, shapes } from './screens/interactions'
import { isometric } from './screens/isometric'
import { landing } from './screens/landing'
import { nowPlaying } from './screens/now-playing'
import { LIKE_SLOT, PIN_SLOT, RINGS_SLOT } from './screens/slots'
import { ringsCard, tuning } from './screens/tuning'

/** Where each frame stands: phones, landing, and stack on top, the boards below. */
const SCENES: { tree: () => TreeNode; x: number; y: number }[] = [
  { tree: nowPlaying, x: 0, y: 0 },
  { tree: concerts, x: 450, y: 0 },
  { tree: tuning, x: 900, y: 0 },
  { tree: landing, x: 1350, y: 0 },
  { tree: isometric, x: 2680, y: 0 },
  { tree: interactions, x: 0, y: 924 },
  { tree: shapes, x: 940, y: 924 },
  { tree: ringsCard, x: 2426, y: 924 }
]
const HANDOFF = { x: 1440, y: 924 }

/** The layer called `name` under `rootId`, depth first, or null. */
function findUnder(graph: SceneGraph, rootId: string, name: string): SceneNode | null {
  for (const node of graph.getChildren(rootId)) {
    if (node.name === name) return node
    const below = findUnder(graph, node.id, name)
    if (below) return below
  }
  return null
}

/** The layer called `name` anywhere under `rootId`. */
function find(graph: SceneGraph, rootId: string, name: string): SceneNode {
  const found = findUnder(graph, rootId, name)
  if (!found) throw new Error(`The motion example has no "${name}"`)
  return found
}

/**
 * Loops `screen` over the whole of `animation`: a Lottie plays on the timeline of the screen it
 * is in, which would otherwise cut it off at the default two seconds.
 */
function loopOver(graph: SceneGraph, screen: SceneNode, animation: SceneNode) {
  const duration = animation.timeline?.duration
  if (duration === undefined) throw new Error(`"${animation.name}" has no timeline`)
  graph.updateNode(screen.id, { timeline: { ...motionTimeline(screen), duration, loop: true } })
}

/** A file's size as the handoff lists it. */
const kilobytes = (bytes: Uint8Array) => `${Math.max(1, Math.round(bytes.byteLength / 1024))} KB`

/**
 * Lumen's motion, as a team would hand it to an app: three phone screens, a landing hero, and
 * the screens laid on an isometric stack, each playing its timeline; two boards of
 * micro-interactions and shape keyframes; and a handoff listing the Lottie files. Two are Airbnb's
 * samples brought in as files, the heart recoloured in Lumen's violet; the third is the tuning
 * rings drawn here, exported as Lottie, and brought back into the Tuning screen.
 */
export async function buildDemoMotion(): Promise<Uint8Array> {
  return withMeasuringRenderer(async (renderer) => {
    const graph = await withMeasuredText(renderer, async () => {
      const graph = new SceneGraph()
      const [page] = graph.getPages()
      graph.updateNode(page.id, { name: MOTION_PAGE })
      setPageBackgrounds(graph, page, [
        { type: 'SOLID', color: parseColor(LUMEN.page), opacity: 1, visible: true }
      ])
      for (const scene of SCENES)
        await renderTree(graph, scene.tree(), { parentId: page.id, x: scene.x, y: scene.y })
      await prepareGraphFonts(graph, [page.id])
      computeAllLayouts(graph, page.id)

      const like = await readSample(SAMPLES.like)
      const pin = await readSample(SAMPLES.pin)
      const rings = await exportedLottie(
        graph,
        find(graph, page.id, MOTION_SCENES.rings).id,
        renderer
      )
      const heart = placeLottie(
        graph,
        find(graph, page.id, LIKE_SLOT),
        like,
        MOTION_ANIMATIONS.like
      )
      recolour(graph, heart.id, LUMEN.violet)
      const venuePin = placeLottie(
        graph,
        find(graph, page.id, PIN_SLOT),
        pin,
        MOTION_ANIMATIONS.pin
      )
      const tuningRings = placeLottie(
        graph,
        find(graph, page.id, RINGS_SLOT),
        rings,
        MOTION_ANIMATIONS.rings
      )
      loopOver(graph, find(graph, page.id, MOTION_SCENES.concerts), venuePin)
      loopOver(graph, find(graph, page.id, MOTION_SCENES.tuning), tuningRings)

      const rows = [
        {
          name: MOTION_ANIMATIONS.like,
          origin: `${SAMPLES.like}, in Lumen violet`,
          screen: MOTION_SCENES.nowPlaying,
          size: kilobytes(like.bytes)
        },
        {
          name: MOTION_ANIMATIONS.pin,
          origin: `${SAMPLES.pin}, as delivered`,
          screen: MOTION_SCENES.concerts,
          size: kilobytes(pin.bytes)
        },
        {
          name: MOTION_SCENES.rings,
          origin: 'Drawn here, exported as Lottie',
          screen: MOTION_SCENES.tuning,
          size: kilobytes(rings.bytes)
        }
      ]
      await renderTree(graph, handoff(rows), { parentId: page.id, ...HANDOFF })
      await prepareGraphFonts(graph, [page.id])
      computeAllLayouts(graph, page.id)
      // The gallery's cover is the landing hero, as wide as the cover is.
      setDocumentThumbnail(graph, find(graph, page.id, MOTION_SCENES.landing).id)
      return graph
    })
    return exportFigFile(graph, { ck: renderer.ck, renderer })
  })
}
