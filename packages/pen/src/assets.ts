import { uniq } from 'es-toolkit/array'

import type { PenDocument, PenNode, PenOverride, PenPaint, PenPaints } from './schema'
import { possibleValues } from './variables'

/**
 * The icon set each of pen.dev's libraries is drawn from: Iconify's for Lucide, Feather, and
 * Phosphor, which pen.dev draws at one weight, and Google's variable fonts for Material Symbols.
 */
const ICON_SETS: Partial<Record<string, string>> = {
  lucide: 'lucide',
  feather: 'feather',
  phosphor: 'ph',
  'Material Symbols Outlined': 'material-symbols-outlined',
  'Material Symbols Rounded': 'material-symbols-rounded',
  'Material Symbols Sharp': 'material-symbols-sharp'
}

/** The libraries pen.dev draws at an icon's `weight`: Material Symbols' variable fonts. */
const WEIGHTED_LIBRARIES = new Set([
  'Material Symbols Outlined',
  'Material Symbols Rounded',
  'Material Symbols Sharp'
])

/** The weight pen.dev draws Material Symbols at when an icon sets none. */
const MATERIAL_SYMBOLS_WEIGHT = 200

/** An icon's name in its set. */
export function iconName(library: string, icon: string): string | null {
  const set = ICON_SETS[library]
  return set ? `${set}:${icon}` : null
}

/** How an icon from `library` is drawn at `weight`: its font's weight axis, for Material Symbols. */
export function iconOptions(
  library: string,
  weight: number | undefined
): Record<string, number> | undefined {
  return WEIGHTED_LIBRARIES.has(library) ? { wght: weight ?? MATERIAL_SYMBOLS_WEIGHT } : undefined
}

/** An icon a document draws: its name in its set and how it is drawn there. */
export interface PenIconRequest {
  name: string
  options?: Record<string, number>
}

/**
 * Whether an image URL names a file in the document's folder: no scheme, no absolute path, and no
 * `..` step out of it.
 */
export function isDocumentAssetPath(url: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') || url.startsWith('\\')) return false
  return !url.split(/[/\\]/).includes('..')
}

/** Whether an image URL carries the image itself, for the host to decode as a URL. */
export function isDataURL(url: string): boolean {
  return /^data:/i.test(url)
}

/** What a document draws from outside itself. */
export interface PenAssets {
  /** Every icon, each way it is drawn. */
  icons: PenIconRequest[]
  /** Images to load: files relative to the document, and data URLs. */
  images: string[]
}

function paintList(paints: PenPaints | undefined): PenPaint[] {
  if (paints === undefined) return []
  return Array.isArray(paints) ? paints : [paints]
}

function paintImages(paints: PenPaints | undefined, images: Set<string>) {
  for (const paint of paintList(paints)) {
    if (typeof paint === 'object' && paint.type === 'image' && typeof paint.url === 'string') {
      if (isDocumentAssetPath(paint.url) || isDataURL(paint.url)) images.add(paint.url)
    }
  }
}

/** Paints with each image file they name renamed by `rebase`; data URLs and others as they are. */
function rebasePaints<T extends PenPaints>(paints: T, rebase: (url: string) => string): T {
  const one = (paint: PenPaint): PenPaint =>
    typeof paint === 'object' &&
    paint.type === 'image' &&
    typeof paint.url === 'string' &&
    isDocumentAssetPath(paint.url)
      ? { ...paint, url: rebase(paint.url) }
      : paint
  return (Array.isArray(paints) ? paints.map(one) : one(paints)) as T
}

function rebaseNode<T extends PenOverride>(node: T, rebase: (url: string) => string): T {
  const rebased: T = { ...node }
  if (node.fill !== undefined) rebased.fill = rebasePaints(node.fill, rebase)
  if (
    node.stroke !== undefined &&
    !(typeof node.stroke === 'object' && 'thickness' in node.stroke)
  ) {
    rebased.stroke = rebasePaints(node.stroke, rebase)
  }
  if (node.children) rebased.children = node.children.map((child) => rebaseNode(child, rebase))
  if (node.descendants) {
    rebased.descendants = Object.fromEntries(
      Object.entries(node.descendants).map(([path, override]) => [
        path,
        rebaseNode(override, rebase)
      ])
    )
  }
  return rebased
}

/**
 * A document with each image file its layers name renamed by `rebase`, such as to the path from
 * another document that imports it, since a file is named relative to the document naming it.
 */
export function rebaseImages(doc: PenDocument, rebase: (url: string) => string): PenDocument {
  return { ...doc, children: doc.children.map((node) => rebaseNode(node, rebase)) }
}

/** What an override, or a `ref` to an icon, sets on the icon it names. */
interface IconOverride {
  /** The pen.dev ID of the icon, or of a `ref` to it. */
  target: string | undefined
  fields: PenOverride
}

interface Found {
  doc: PenDocument
  /** Requests by their name and options, so each is listed once. */
  icons: Map<string, PenIconRequest>
  images: Set<string>
  /** Every node by its pen.dev ID. */
  nodes: Map<string, PenOverride>
  iconNodes: PenOverride[]
  iconOverrides: IconOverride[]
}

/**
 * Every weight a field can take, through the variables it names. A value that is no number, or a
 * variable without one, leaves the weight unset, as drawing reads it.
 */
function possibleWeights(weight: PenOverride['weight'], doc: PenDocument): (number | undefined)[] {
  if (weight === undefined) return [undefined]
  if (typeof weight === 'number') return [weight]
  const values = possibleValues(weight, doc).map((value) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  })
  return values.length > 0 ? values : [undefined]
}

/** Every value a name can take, through the variables it names. */
function possibleNames(name: string | undefined, doc: PenDocument): string[] {
  return name ? possibleValues(name, doc) : []
}

/** Every icon, library, and weight that some nodes set. */
interface IconParts {
  icons: string[]
  libraries: string[]
  weights: (number | undefined)[]
}

function iconParts(nodes: readonly PenOverride[], doc: PenDocument): IconParts {
  return {
    icons: uniq(nodes.flatMap((node) => possibleNames(node.icon, doc))),
    libraries: uniq(nodes.flatMap((node) => possibleNames(node.library, doc))),
    // An icon that sets no weight has its library's; an override that sets none leaves it alone.
    weights: uniq(
      nodes
        .filter((node) => node.type === 'icon' || node.weight !== undefined)
        .flatMap((node) => possibleWeights(node.weight, doc))
    )
  }
}

/** Lists an icon as `fields` set it, with every value `rest` holds for each part they leave out. */
function addIcon(fields: PenOverride, rest: IconParts, found: Found) {
  const { doc } = found
  const icons = fields.icon ? possibleNames(fields.icon, doc) : rest.icons
  const libraries = fields.library ? possibleNames(fields.library, doc) : rest.libraries
  const weights = fields.weight === undefined ? rest.weights : possibleWeights(fields.weight, doc)
  for (const library of libraries) {
    for (const icon of icons) {
      // A variable without a name in some theme draws no icon there.
      const name = icon ? iconName(library, icon) : null
      if (!name) continue
      for (const weight of weights) {
        const options = iconOptions(library, weight)
        found.icons.set(`${name}\0${JSON.stringify(options ?? null)}`, { name, options })
      }
    }
  }
}

/** The node `id` names, through the refs to it. */
function referencedNode(id: string | undefined, nodes: Found['nodes']): PenOverride | undefined {
  const seen = new Set<string>()
  let node = id === undefined ? undefined : nodes.get(id)
  while (node?.type === 'ref' && node.ref && !seen.has(node.ref)) {
    seen.add(node.ref)
    node = nodes.get(node.ref)
  }
  return node
}

/**
 * Lists the icons overrides draw. An override sets only some of an icon's name, library, and
 * weight, so each it leaves out may be any the icon's own node or another override of it sets. One
 * naming a layer that is no icon of its own, such as a variant set or a layer another override
 * replaces with an icon, may be of any icon in the document.
 */
function addOverriddenIcons(found: Found) {
  const byIcon = new Map<PenOverride | undefined, PenOverride[]>()
  for (const { target, fields } of found.iconOverrides) {
    const node = referencedNode(target, found.nodes)
    const icon = node?.type === 'icon' ? node : undefined
    const overrides = byIcon.get(icon)
    if (overrides) overrides.push(fields)
    else byIcon.set(icon, [fields])
  }
  for (const [icon, overrides] of byIcon) {
    const rest = iconParts([...(icon ? [icon] : found.iconNodes), ...overrides], found.doc)
    for (const fields of overrides) {
      if (icon || fields.icon) addIcon(fields, rest, found)
    }
  }
}

function collect(node: PenOverride, found: Found, path?: string) {
  if (node.id) found.nodes.set(node.id, node)
  if (node.type === 'icon') {
    found.iconNodes.push(node)
    addIcon(node, iconParts([node], found.doc), found)
  } else if (node.type === undefined || node.type === 'ref') {
    if (node.icon || node.library || node.weight !== undefined) {
      // An override can swap the `ref` it changes for another.
      const target = node.ref ?? path?.split('/').at(-1)
      found.iconOverrides.push({ target, fields: node })
    }
  }
  paintImages(node.fill, found.images)
  if (!(typeof node.stroke === 'object' && 'thickness' in node.stroke)) {
    paintImages(node.stroke, found.images)
  }
  for (const child of node.children ?? []) collect(child, found)
  for (const [at, override] of Object.entries(node.descendants ?? {})) collect(override, found, at)
}

/**
 * The icons and the image files a document draws, so a host can load them before reading it. An
 * icon, library, or weight bound to a variable counts every value the variable has.
 */
export function penAssets(doc: PenDocument): PenAssets {
  const found: Found = {
    doc,
    icons: new Map(),
    images: new Set(),
    nodes: new Map(),
    iconNodes: [],
    iconOverrides: []
  }
  for (const node of doc.children) collect(node satisfies PenNode, found)
  addOverriddenIcons(found)
  return { icons: [...found.icons.values()], images: [...found.images] }
}
