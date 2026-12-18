/** @jsxImportSource react */
/**
 * shadcn/ui as a document: a cover, then a page per component with what its documentation says,
 * the component as a set of its variants in every interaction state, and the examples shadcn
 * shows for it, drawn from the modules its CLI installed as an app draws them. Controls built on
 * a Radix root are marked with the behaviour they bind, so the import makes them behave in
 * preview and code.
 */
import type { ReactElement, ReactNode } from 'react'

import { kitComponent, type KitAbout, type KitCell, type KitMarks, type KitModules } from '../kit'
import { RenderBoundary } from '../react/boundary'
import { drawStory, KitHost } from '../react/host'
import { storyPages, variantArgs, variantMarks, type StorySet } from '../stories'
import { blockScreens } from './blocks'
import { SHADCN_PAGES } from './components'
import { thumbnail } from './thumbnail'

/** What the documentation's links are called on the page. */
const LINK_LABELS: Record<string, string> = { doc: 'Radix docs', api: 'API reference' }

/** Tailwind's radius scale, which the theme's radius sets. */
const RADII = ['sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl']
/** Steps of Tailwind's spacing scale, each a multiple of the theme's spacing. */
const SPACING = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32]
/** Tailwind's type scale. */
const TYPE_SIZES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl']

/** A swatch of each of the theme's colors, named after its custom property. */
function Swatches({ colors }: { colors: string[] }) {
  return (
    <div className="grid grid-cols-6 gap-4">
      {colors.map((color) => (
        <div key={color} className="flex flex-col gap-2">
          <div
            className="h-16 rounded-lg border border-border"
            style={{ background: `var(${color})` }}
          />
          <span className="text-xs text-muted-foreground">{color.slice(2)}</span>
        </div>
      ))}
    </div>
  )
}

/** How wide the labels of a set's rows are. */
const ROW_LABEL_WIDTH = 160

/** A set drawn in rows of states, with the states above it and each row's values beside it. */
/** How far a row's label sits from the top of a row of overlays, level with their triggers. */
const TOP_LABEL_OFFSET = 8

function LabelledSet({
  rows,
  columns,
  cell,
  align,
  children
}: {
  rows: string[]
  columns: readonly string[]
  cell: KitCell
  align?: 'start' | 'center'
  children: ReactNode
}) {
  const label = 'flex items-center text-xs text-muted-foreground'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex" style={{ paddingLeft: ROW_LABEL_WIDTH }}>
        {columns.map((column) => (
          <div key={column} className={`${label} shrink-0`} style={{ width: cell.width }}>
            {column}
          </div>
        ))}
      </div>
      <div className="flex">
        <div className="flex shrink-0 flex-col" style={{ width: ROW_LABEL_WIDTH }}>
          {rows.map((row) => (
            <div
              key={row}
              className={label}
              style={
                align === 'start'
                  ? { height: cell.height, alignItems: 'flex-start', paddingTop: TOP_LABEL_OFFSET }
                  : { height: cell.height }
              }
            >
              {row}
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </div>
  )
}

/** A set's variants, each its story's render with its args, hosted with its marks. */
function variants(marks: KitMarks, set: StorySet): ReactNode[] {
  return set.rows.flatMap((row) =>
    set.columns.map((column) => (
      <KitHost
        key={`${row.label}${column.label}`}
        marks={variantMarks(marks, set, row, column)}
        reka={set.spec.reka}
      >
        {drawStory(set.drawing, variantArgs(set, row, column))}
      </KitHost>
    ))
  )
}

export default function page(
  marks: KitMarks,
  modules: KitModules,
  about: KitAbout,
  stories: KitModules
): ReactElement {
  const sets = new Map(storyPages(stories).map((each) => [each.module, each.sets]))
  const pages = SHADCN_PAGES.map((module) => {
    const doc = about.docs[module]
    const drawing = sets.get(module)
    if (!drawing) throw new Error(`No stories draw ${module}`)
    const Examples = kitComponent(modules, `${module}-example`, 'default')
    return (
      <section
        key={module}
        {...marks.page(doc.title)}
        className="flex w-[1280px] flex-col gap-12 bg-background p-16 text-foreground"
      >
        <header className="flex max-w-2xl flex-col gap-3">
          <h1 className="text-4xl font-semibold tracking-tight">{doc.title}</h1>
          <p className="text-lg text-muted-foreground">{doc.description}</p>
          <p className="text-sm text-muted-foreground">
            {Object.entries(doc.links).map(([label, href], index) => (
              <span key={label}>
                {index > 0 && ' · '}
                <a href={href} className="underline underline-offset-4">
                  {LINK_LABELS[label] ?? label}
                </a>
              </span>
            ))}
          </p>
        </header>
        <Section title="Component">
          {drawing.map((set, _, all) => {
            // A set is named as the component's documentation names it, unless it names itself.
            const name = set.spec.set ?? doc.title
            const named = { ...set, name }
            const { cell, align } = set.spec
            const drawn = cell ? (
              <LabelledSet
                key={name}
                rows={set.rows.map((row) => row.label || 'Default')}
                columns={set.columns.map((column) => column.label)}
                cell={cell}
                align={align}
              >
                <div {...marks.set(name, { columns: set.columns.length, cell, align })}>
                  {variants(marks, named)}
                </div>
              </LabelledSet>
            ) : (
              <div key={name} {...marks.set(name)}>
                {variants(marks, named)}
              </div>
            )
            // A page of several sets, such as a group and its item, names each.
            if (all.length === 1) return drawn
            return (
              <div key={name} className="flex flex-col gap-2">
                <h3 className="text-xs text-muted-foreground">{name}</h3>
                {drawn}
              </div>
            )
          })}
        </Section>
        <Section title="Examples">
          <RenderBoundary name={`The ${doc.title} examples`}>
            <Examples />
          </RenderBoundary>
        </Section>
        <Section title="Examples in dark">
          <div {...marks.mode('Dark')} className="rounded-xl bg-background p-6">
            <RenderBoundary name={`The ${doc.title} examples`}>
              <Examples />
            </RenderBoundary>
          </div>
        </Section>
      </section>
    )
  })
  const foundations = (
    <section
      {...marks.page('Foundations')}
      className="flex w-[1280px] flex-col gap-12 bg-background p-16 text-foreground"
    >
      <header className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">Foundations</h1>
        <p className="text-lg text-muted-foreground">
          The theme's variables, in light and dark: its colors, its radius scale, its spacing, and
          its type.
        </p>
      </header>
      <Section title="Colors">
        <Swatches colors={about.theme.colors} />
      </Section>
      <Section title="Colors in dark">
        <div {...marks.mode('Dark')} className="rounded-xl bg-background p-6">
          <Swatches colors={about.theme.colors} />
        </div>
      </Section>
      <Section title="Radius">
        <div className="flex flex-wrap gap-6">
          {RADII.map((radius) => (
            <div key={radius} className="flex flex-col items-center gap-2">
              <div className={`size-20 border border-border bg-muted rounded-${radius}`} />
              <span className="text-xs text-muted-foreground">{radius}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Spacing">
        <div className="flex flex-col gap-2">
          {SPACING.map((step) => (
            <div key={step} className="flex items-center gap-4">
              <span className="w-8 text-xs text-muted-foreground">{step}</span>
              <div
                className="h-3 rounded-sm bg-primary"
                style={{ width: `calc(var(--spacing) * ${step})` }}
              />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Type">
        <div className="flex flex-col gap-3">
          {TYPE_SIZES.map((size) => (
            <p key={size} className={`text-${size}`}>
              {size} · The quick brown fox jumps over the lazy dog
            </p>
          ))}
        </div>
      </Section>
    </section>
  )
  const cover = (
    <section
      {...marks.page('Cover')}
      className="flex w-[1280px] flex-col gap-24 bg-background p-16 text-foreground"
    >
      <div className="flex flex-col gap-4">
        <h1 className="text-6xl font-semibold tracking-tight">shadcn/ui</h1>
        <p className="max-w-2xl text-xl text-muted-foreground">
          shadcn/ui's components as its CLI installs them on Radix, with the nova style and the
          neutral theme, in light and dark. Each page has a component with its variants in every
          state, and the examples shadcn shows for it.
        </p>
      </div>
      <div className="flex flex-col gap-6">
        <h2 className="text-sm font-medium">Credits</h2>
        <ul className="grid grid-cols-4 gap-8">
          {about.credits.map((credit) => (
            <li key={credit.name} className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{credit.name}</span>
              <span className="text-muted-foreground">
                © {credit.author} · {credit.license}
              </span>
              <span className="text-muted-foreground">{credit.url.replace('https://', '')}</span>
            </li>
          ))}
        </ul>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Drawn by OpenPencil from shadcn/ui's sources and shared under the {about.license} License.
          Not made or endorsed by shadcn/ui or the projects above.
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Installed with {about.installer} ·{' '}
        {SHADCN_PAGES.map((module) => about.docs[module].title).join(' · ')}
      </p>
    </section>
  )
  const blocks = (
    <section
      {...marks.page('Blocks')}
      className="flex w-[1408px] flex-col gap-12 bg-background p-16 text-foreground"
    >
      <header className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">Blocks</h1>
        <p className="text-lg text-muted-foreground">
          Whole screens shadcn/ui builds from its components, which are instances of the components
          on the other pages.
        </p>
      </header>
      {blockScreens(modules)}
    </section>
  )
  // An app wraps itself in the tooltip provider, which the examples that show tooltips need.
  const TooltipProvider = kitComponent(modules, 'tooltip', 'TooltipProvider')
  return (
    <TooltipProvider>
      <div className="flex flex-col font-sans">
        {cover}
        {thumbnail(marks, modules, about, 'Cover')}
        {foundations}
        {pages}
        {blocks}
      </div>
    </TooltipProvider>
  )
}
