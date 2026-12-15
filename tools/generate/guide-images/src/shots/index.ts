import { SHOTS as aiChat } from './ai-chat.ts'
import { SHOTS as autoLayout } from './auto-layout.ts'
import { SHOTS as behaviours } from './behaviours.ts'
import { SHOTS as canvasNavigation } from './canvas-navigation.ts'
import { SHOTS as checkingDesigns } from './checking-designs.ts'
import { SHOTS as cloudAccount } from './cloud/account.ts'
import { SHOTS as cloudConnect } from './cloud/connect.ts'
import { SHOTS as cloudDocuments } from './cloud/documents.ts'
import { SHOTS as cloudSharing } from './cloud/sharing.ts'
import { SHOTS as components } from './components/index.ts'
import { SHOTS as componentLibraries } from './components/libraries.ts'
import { SHOTS as drawingShapes } from './drawing-shapes.ts'
import { SHOTS as exporting } from './exporting.ts'
import { SHOTS as files } from './files.ts'
import { SHOTS as gettingStarted } from './getting-started.ts'
import { SHOTS as icons } from './icons.ts'
import { SHOTS as layersAndPages } from './layers-and-pages.ts'
import { SHOTS as motion } from './motion.ts'
import { SHOTS as penTool } from './pen-tool.ts'
import { SHOTS as responsiveCard } from './responsive-card.ts'
import { SHOTS as selectionAndManipulation } from './selection-and-manipulation.ts'
import type { Shot } from './shared.ts'
import { SHOTS as slides } from './slides.ts'
import { SHOTS as specs } from './specs.ts'
import { SHOTS as statuses } from './statuses.ts'
import { SHOTS as textEditing } from './text-editing.ts'
import { SHOTS as variables } from './variables.ts'
import { SHOTS as vectorEdit } from './vector-edit.ts'

export type { Shot }

/** The guide's pages by the folder their pictures go in, which is their address in the docs. */
const PAGES: Record<string, Record<string, Shot>> = {
  'ai-chat': aiChat,
  'auto-layout': autoLayout,
  behaviours,
  'canvas-navigation': canvasNavigation,
  'checking-designs': checkingDesigns,
  'cloud/account': cloudAccount,
  'cloud/connect': cloudConnect,
  'cloud/documents': cloudDocuments,
  'cloud/sharing': cloudSharing,
  'component-libraries': componentLibraries,
  components,
  'drawing-shapes': drawingShapes,
  exporting,
  files,
  'getting-started': gettingStarted,
  icons,
  'layers-and-pages': layersAndPages,
  motion,
  'pen-tool': penTool,
  'responsive-card': responsiveCard,
  'selection-and-manipulation': selectionAndManipulation,
  slides,
  specs,
  statuses,
  'text-editing': textEditing,
  variables,
  'vector-edit': vectorEdit
}

/** Every picture in the guide, by `<page>/<picture>`, the name `GuideImage` takes. */
export const SHOTS: Record<string, Shot> = Object.fromEntries(
  Object.entries(PAGES).flatMap(([page, shots]) =>
    Object.entries(shots).map(([name, shot]) => [`${page}/${name}`, shot])
  )
)
