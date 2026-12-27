import type { Page } from '@playwright/test'

export type NavigationScenario =
  | 'light'
  | 'large-flat'
  | 'raster-stress'
  | 'specs'
  | 'current-document'

/** The scenarios `--scenario` takes. */
export const NAVIGATION_SCENARIOS: readonly NavigationScenario[] = [
  'light',
  'large-flat',
  'raster-stress',
  'specs',
  'current-document'
]

/** How many specs the `specs` scenario places, and how many sections each has. */
const SPEC_COUNT = 24
const SPEC_SECTIONS = 12

/** A long spec: sections of headings, prose with marks, lists, a checklist, quotes, and code. */
function specMarkdown(index: number): string {
  const sections = Array.from({ length: SPEC_SECTIONS }, (_, section) =>
    [
      `## Section ${index + 1}.${section + 1}`,
      'Body text with **bold**, *italic*, `code`, and a [link](https://openpencil.dev) that wraps across the width of the page more than once.',
      '- First point\n- Second point\n  - Nested point',
      '- [ ] Open task\n- [x] Done task',
      '> A quoted note about the section.',
      '```ts\nconst value = ' + String(section) + '\n```'
    ].join('\n\n')
  )
  return [`# Spec ${index + 1}`, ...sections].join('\n\n') + '\n'
}

/** Places `SPEC_COUNT` long specs in a grid, each laid out once its fonts load. */
async function setupSpecs(page: Page): Promise<void> {
  const documents = Array.from({ length: SPEC_COUNT }, (_, index) => specMarkdown(index))
  await page.evaluate(async (markdowns) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not available')
    const pageId = store.state.currentPageId
    for (const id of store.graph.getNode(pageId)?.childIds ?? []) store.graph.deleteNode(id)
    const columns = Math.ceil(Math.sqrt(markdowns.length))
    for (const [index, markdown] of markdowns.entries()) {
      const position = { x: (index % columns) * 800, y: Math.floor(index / columns) * 4000 }
      await store.placeSpecMarkdown(pageId, position, markdown)
    }
    store.clearSelection()
    store.requestRender()
  }, documents)
}

export async function setupScenario(page: Page, scenario: NavigationScenario): Promise<void> {
  if (scenario === 'current-document') return
  if (scenario === 'specs') {
    await setupSpecs(page)
    await nextFrame(page)
    return
  }
  await page.evaluate((selectedScenario) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not available')
    const pageId = store.state.currentPageId
    const existing = store.graph.getNode(pageId)?.childIds ?? []
    for (const id of existing) store.graph.deleteNode(id)

    let count = 1_000
    if (selectedScenario === 'light') count = 80
    else if (selectedScenario === 'large-flat') count = 5_000
    const columns = Math.ceil(Math.sqrt(count))
    for (let index = 0; index < count; index++) {
      const row = Math.floor(index / columns)
      const column = index % columns
      const type = index % 3 === 0 ? 'ELLIPSE' : 'RECTANGLE'
      store.graph.createNode(type, pageId, {
        x: column * 96,
        y: row * 96,
        width: 80,
        height: 80,
        cornerRadius: type === 'RECTANGLE' ? index % 16 : 0,
        fills: [
          {
            type: 'SOLID',
            color: {
              r: 0.2 + (index % 5) * 0.12,
              g: 0.25 + (index % 4) * 0.12,
              b: 0.45 + (index % 3) * 0.15,
              a: 1
            },
            visible: true,
            opacity: 1
          }
        ],
        effects:
          selectedScenario === 'raster-stress' && index % 4 === 0
            ? [
                {
                  type: 'DROP_SHADOW',
                  color: { r: 0, g: 0, b: 0, a: 0.35 },
                  offset: { x: 8, y: 12 },
                  radius: 16,
                  spread: 2,
                  visible: true,
                  blendMode: 'NORMAL'
                }
              ]
            : []
      })
    }
    store.requestRender()
  }, scenario)
  await nextFrame(page)
}

function nextFrame(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
  )
}
