import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { mapKeys, omit } from 'es-toolkit'

import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { exportStorybook, variantStories, type VariantStory } from '@open-pencil/dom-css'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isOverlayKind, readBehaviour } from '@open-pencil/scene-graph/behaviours'
/**
 * Design to code and back: exports a kit's components to React, draws every variant from the
 * generated code as a story would, imports what it draws, and compares each variant with the one
 * the kit drew from the kit's own source.
 */
import { compareCodeUnits } from '@open-pencil/std/strings'

import { compileKitStylesheet, renderKitPage } from '../build'
import type { KitDefinition, KitSources } from '../kit'
import { compareVariant, codeSmells, type CodeSmells, type VariantDiff } from './compare'
import { PLAN_MODULE, VARIANT_PREFIX, type RoundTripPlan } from './page'

/** How one generated component came back: its variants, and what its code does by hand. */
export interface ComponentTrip {
  /** The set's variants the generated component draws from args. */
  variants: number
  /** Those it draws as the kit did, every layer in place. */
  matching: number
  /** Layers drawn out of place, in another color or opacity, or with other text, over all variants. */
  offLayers: number
  /** Variants drawn with more or fewer layers than the kit's. */
  otherLayers: number
  code: CodeSmells
  /** What differs first in the first variant that differs, named after it, as a reader checks it. */
  first: string | null
}

export type RoundTripReport = Record<string, ComponentTrip>

/** How the generated components are styled: utilities, or utilities chosen by `tv()`. */
export type RoundTripStyling = 'tailwind' | 'tailwind-variants'

/** A story file's title, `document/Page/Set`, and the component it imports. */
function storyOf(content: string): { title: string; name: string; path: string } | null {
  const title = /title: '([^']+)'/.exec(content)?.[1]
  const component = /import \{ (\w+) \} from '\.\/([^']+)';/.exec(content)
  if (!title || !component) return null
  return { title, name: component[1], path: component[2] }
}

/** The component set a story's title names: the set of that name on that page. */
function storySet(graph: SceneGraph, title: string): SceneNode | undefined {
  const [pageName, setName] = title.split('/').slice(-2)
  const page = graph.getPages().find(({ name }) => name === pageName)
  if (!page) return undefined
  return graph
    .flattenTree(page.id)
    .map(({ node }) => node)
    .find((node) => node.type === 'COMPONENT_SET' && node.name === setName)
}

/**
 * An overlay's variants held open by its controlled `open`, where its stories open it from
 * `defaultOpen`. On one page each overlay that opens takes focus, which closes those opened
 * before it, as a story alone on its page never sees; the kit holds its own open the same way.
 */
function heldOpen(set: SceneNode, variants: VariantStory[] | null): VariantStory[] | null {
  const behaviour = readBehaviour(set)
  if (!variants || !behaviour || !isOverlayKind(behaviour.kind)) return variants
  return variants.map((variant) => ({
    ...variant,
    args: mapKeys(variant.args, (_, name) => (name === 'defaultOpen' ? 'open' : name))
  }))
}

/**
 * Exports the kit's graph to React components styled with Tailwind, into its installed project
 * so they import what its own components do, and plans a page of their variants.
 */
async function exportComponents(
  graph: SceneGraph,
  folder: string,
  styling: RoundTripStyling
): Promise<{
  plan: RoundTripPlan
  modules: Record<string, string>
  sets: Map<string, SceneNode>
  tokens: string
}> {
  await rm(folder, { recursive: true, force: true })
  const files = await exportStorybook(graph, { framework: 'react', styling })
  for (const file of files) {
    const path = join(folder, file.path)
    await mkdir(dirname(path), { recursive: true })
    await Bun.write(path, file.content)
  }
  const plan: RoundTripPlan = []
  const modules: Record<string, string> = {}
  const sets = new Map<string, SceneNode>()
  for (const file of files) {
    if (!file.path.endsWith('.stories.ts') || typeof file.content !== 'string') continue
    const story = storyOf(file.content)
    const set = story && storySet(graph, story.title)
    const variants = set && heldOpen(set, variantStories(graph, set, 'react'))
    if (!story || !set || !variants) continue
    const module = `round-trip:${story.path}`
    modules[module] = join(folder, `${story.path}.tsx`)
    sets.set(module, set)
    plan.push({ module, name: story.name, variants })
  }
  // The design tokens the components' classes name, in the export's folder for the document.
  const tokens = files.find((file) => file.path.endsWith('/tokens.css'))
  return {
    plan,
    modules,
    sets,
    tokens: typeof tokens?.content === 'string' ? tokens.content : ''
  }
}

/**
 * Round-trips the kit whose graph `graph` is: what each component it generates draws, compared
 * with the variants the kit drew.
 */
export async function roundTrip(
  kit: KitDefinition,
  graph: SceneGraph,
  styling: RoundTripStyling = 'tailwind'
): Promise<RoundTripReport> {
  const sources = await kit.sources()
  // Under the stylesheet's folder, which Tailwind reads for the classes the components use.
  const folder = join(dirname(sources.stylesheet), 'round-trip')
  const { plan, modules, sets, tokens } = await exportComponents(graph, folder, styling)
  const planPath = join(folder, 'plan.json')
  await Bun.write(planPath, JSON.stringify(plan))
  // The generated components are drawn as they are, not as instances of the kit's.
  const tripKit: KitDefinition = {
    ...omit(kit, ['instances']),
    page: join(import.meta.dir, 'page.tsx')
  }
  // The trip's page draws the generated components itself, so the kit's stories stay out.
  const tripSources: KitSources = {
    ...omit(sources, ['stories']),
    modules: { ...modules, [PLAN_MODULE]: planPath }
  }
  const html = await renderKitPage(tripKit, tripSources, {
    installer: sources.installer,
    docs: {},
    license: kit.license,
    credits: kit.credits,
    theme: { colors: [] }
  })
  const cssText = `${await compileKitStylesheet(tripKit, tripSources, html)}\n${tokens}`
  const { graph: drawn } = await readHTMLDocument(html, {
    // Hides the parts Radix keeps closed, as another tab's panel, as the kit's own import does.
    components: true,
    cssText,
    baseURL: pathToFileURL(`${dirname(sources.stylesheet)}/`).href
  })
  const byName = new Map([...drawn.getAllNodes()].map((node) => [node.name, node]))
  const report: RoundTripReport = {}
  for (const { module, name, variants } of plan) {
    const set = sets.get(module)
    if (!set) continue
    const diffs: VariantDiff[] = variants.flatMap(({ variantId }) => {
      const original = graph.getNode(variantId)
      const box = byName.get(`${VARIANT_PREFIX}${variantId}`)
      const [rendered] = box ? drawn.getChildren(box.id) : []
      if (!original || !rendered) return []
      const diff = compareVariant(graph, original, drawn, rendered)
      // Named after the variant, as a set of many tells which one to look at.
      return [{ ...diff, first: diff.first && `${original.name}: ${diff.first}` }]
    })
    report[name] = {
      variants: variants.length,
      matching: diffs.filter((diff) => diff.sameLayers && diff.offLayers === 0).length,
      offLayers: diffs.reduce((sum, diff) => sum + diff.offLayers, 0),
      otherLayers: diffs.filter((diff) => !diff.sameLayers).length,
      code: codeSmells(await Bun.file(modules[module]).text()),
      first: diffs.find((diff) => diff.first)?.first ?? null
    }
  }
  return Object.fromEntries(Object.entries(report).sort(([a], [b]) => compareCodeUnits(a, b)))
}
