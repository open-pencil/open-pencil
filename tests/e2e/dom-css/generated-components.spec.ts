import type { ViteDevServer } from 'vite'

import { createSceneGeometry, motionAtPlayhead } from '@open-pencil/core/geometry'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import { serveComponent, serveLayerComponent } from '#tests/helpers/dom-css/components/app'
import {
  disclosureGraph,
  drawnMotionGraph,
  numberFieldGraph,
  overlayGraph,
  pulsingSwitchGraph,
  radioGroupGraph,
  sectionGraph,
  sliderGraph,
  switchGraph,
  tabsGraph,
  textFieldGraph,
  turningMotionGraph
} from '#tests/helpers/dom-css/components/graphs'

import { expect, test } from '../fixtures'

const OVERLAYS = ['popover', 'tooltip', 'hoverCard', 'dropdownMenu', 'select', 'dialog'] as const

for (const framework of ['vue', 'react'] as const) {
  test.describe(`generated ${framework} components in a browser`, () => {
    let server: ViteDevServer | undefined
    test.afterEach(async () => {
      await server?.close()
      server = undefined
    })

    test('a switch toggles on click and its state styles move the thumb', async ({
      page
    }, info) => {
      server = await serveComponent(switchGraph(), framework, info.outputPath('switch'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const control = page.locator('#enabled').getByRole('switch')
      const thumb = page.locator('#enabled [class*="switch__thumb"]')
      await expect(control).toHaveAttribute('data-state', 'unchecked')
      await expect(thumb).toHaveCSS('left', '2px')
      // A caller's class joins the generated one, which still styles the root.
      await expect(control).toHaveClass(/custom/)
      await expect(control).toHaveCSS('width', '40px')

      await control.click()
      await expect(control).toHaveAttribute('data-state', 'checked')
      await expect(thumb).toHaveCSS('left', '20px')
      await expect(control).toHaveCSS('background-color', 'rgb(77, 69, 230)')

      const disabled = page.locator('#disabled').getByRole('switch')
      await disabled.click({ force: true })
      await expect(disabled).toHaveAttribute('data-state', 'unchecked')
    })

    test('a layer with motion plays it with the Motion library, looping', async ({
      page
    }, info) => {
      server = await serveComponent(pulsingSwitchGraph(), framework, info.outputPath('pulse'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const glow = page.locator('#enabled [class*="switch__glow"]')
      const opacity = () => glow.evaluate((element) => Number(getComputedStyle(element).opacity))
      // It fades out and back as the timeline loops, and the switch still works.
      // Polled more often than the loop's second, which a backing-off poll would land in phase with.
      const often = { intervals: [50] }
      await expect.poll(opacity, often).toBeLessThan(0.3)
      await expect.poll(opacity, often).toBeGreaterThan(0.7)
      // A second fade shows it loops rather than playing once.
      await expect.poll(opacity, often).toBeLessThan(0.3)
      const control = page.locator('#enabled').getByRole('switch')
      await control.click()
      await expect(control).toHaveAttribute('data-state', 'checked')
    })

    test("a vector's paint, a line's trim, and a text stagger play with the Motion library", async ({
      page
    }, info) => {
      const warnings: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          warnings.push(message.text())
      })
      const { graph, frameId } = drawnMotionGraph()
      server = await serveLayerComponent(graph, frameId, framework, info.outputPath('drawn'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const often = { intervals: [50] }
      // The star turns from red toward blue as the 2 s timeline plays.
      const star = page.locator('svg[class*="star"]')
      const blue = () =>
        star.evaluate((element) => {
          const [, , b] = getComputedStyle(element).fill.match(/\d+/g)?.map(Number) ?? []
          return b ?? 0
        })
      // Between red and blue in one sample: it moves through them, not jumps between.
      await expect
        .poll(async () => {
          const value = await blue()
          return value > 64 && value < 192
        }, often)
        .toBe(true)
      // The line draws on: its shown dash grows over its length of 1.
      const drawn = () =>
        page.locator('svg[class*="rule"] line').evaluate((line) => {
          const dashes = getComputedStyle(line).strokeDasharray.split(',').map(Number.parseFloat)
          return dashes[2] ?? 0
        })
      await expect
        .poll(async () => {
          const length = await drawn()
          return length > 0.25 && length < 0.75
        }, often)
        .toBe(true)
      // The title's second word comes in after its first.
      const words = page.locator('[class*="title"] > span')
      await expect(words).toHaveCount(2)
      const faded = () =>
        words.evaluateAll((spans) => spans.map((span) => Number(getComputedStyle(span).opacity)))
      await expect
        .poll(async () => {
          const [first = 0, second = 0] = await faded()
          return first > second + 0.2
        }, often)
        .toBe(true)
      // React takes SVG attributes in camelCase, so it warns of none.
      expect(warnings.filter((text) => /Invalid DOM property/.test(text))).toEqual([])
    })

    test('layers that turn in 3D, or turn and stretch, end where the timeline draws them', async ({
      page
    }, info) => {
      const { graph, frameId } = turningMotionGraph()
      server = await serveLayerComponent(graph, frameId, framework, info.outputPath('turning'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const view = motionAtPlayhead(graph, { frameId, time: 0.6, sceneVersion: 0 })
      const [card] = graph.getChildren(frameId)
      const corners = createSceneGeometry(graph, null, view).drawnCorners(card)
      const xs = corners.map(({ x }) => x)
      const ys = corners.map(({ y }) => y)
      const edges = {
        card: [minOf(xs), minOf(ys), maxOf(xs), maxOf(ys)],
        // Stretched over its own turn of 20° and under the timeline's 50°, as Figma draws it.
        tag: [253.25, 48.8, 346.75, 161.2]
      }
      for (const [name, drawn] of Object.entries(edges)) {
        const strays = () =>
          page.locator(`[class*="${name}"]`).evaluate((element, edges) => {
            const root = element.parentElement?.getBoundingClientRect()
            const { left, top, right, bottom } = element.getBoundingClientRect()
            const [x, y] = [root?.left ?? 0, root?.top ?? 0]
            const played = [left - x, top - y, right - x, bottom - y]
            return edges.reduce((far, edge, at) => Math.max(far, Math.abs(played[at] - edge)), 0)
          }, drawn)
        await expect.poll(strays, { message: name }).toBeLessThan(1)
      }
    })

    test("the default story's play function turns the switch on", async ({ page }, info) => {
      server = await serveComponent(switchGraph(), framework, info.outputPath('story'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      await expect(page.locator('#story')).toHaveAttribute('data-played', 'yes')
      await expect(page.locator('#story').getByRole('switch')).toHaveAttribute(
        'data-state',
        'checked'
      )
    })

    for (const kind of OVERLAYS)
      test(`the default story's play function opens and closes a ${kind}`, async ({
        page
      }, info) => {
        const served = await serveComponent(overlayGraph(kind), framework, info.outputPath(kind))
        try {
          await page.goto(served.resolvedUrls?.local[0] ?? '')
          await expect(page.locator('#story')).toHaveAttribute('data-played', 'yes')
        } finally {
          await served.close()
        }
      })

    test('a switch in the content of a section is the generated switch, operable', async ({
      page
    }, info) => {
      server = await serveComponent(
        sectionGraph(),
        framework,
        info.outputPath('section'),
        'Section'
      )
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      await page.locator('#enabled').getByRole('button').first().click()
      const nested = page.locator('#enabled').getByRole('switch')
      // It starts as the design draws it and keeps working as a switch.
      await expect(nested).toHaveAttribute('data-state', 'checked')
      await nested.click()
      await expect(nested).toHaveAttribute('data-state', 'unchecked')
      await expect(page.locator('#enabled [class*="switch__thumb"]')).toHaveCSS('left', '2px')
      // The section only places the switch; its own state styles still paint it.
      await expect(nested).toHaveCSS('background-color', 'rgb(204, 214, 224)')
    })

    test('a radio group chooses the radio clicked, starting on the one drawn chosen', async ({
      page
    }, info) => {
      server = await serveComponent(radioGroupGraph(), framework, info.outputPath('plan'), 'Plan')
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const enabled = page.locator('#enabled')
      await expect(enabled.getByRole('radio', { name: 'Basic' })).toBeChecked()
      await enabled.getByRole('radio', { name: 'Pro' }).click()
      await expect(enabled.getByRole('radio', { name: 'Pro' })).toBeChecked()
      await expect(enabled.getByRole('radio', { name: 'Basic' })).not.toBeChecked()
    })

    test('tabs show the panel of the tab clicked', async ({ page }, info) => {
      server = await serveComponent(tabsGraph(), framework, info.outputPath('tabs'), 'Settings')
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const enabled = page.locator('#enabled')
      await expect(enabled.getByText('Account settings')).toBeVisible()
      await enabled.getByRole('tab', { name: 'Password' }).click()
      await expect(enabled.getByText('Password settings')).toBeVisible()
      await expect(enabled.getByText('Account settings')).toBeHidden()
    })

    test('a slider moves by its step from the keyboard, within its range', async ({
      page
    }, info) => {
      server = await serveComponent(sliderGraph(), framework, info.outputPath('slider'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const thumb = page.locator('#enabled').getByRole('slider')
      await expect(thumb).toHaveAttribute('aria-valuenow', '60')
      // The root lays out at the size the design draws, though Reka and Radix render a span.
      await expect(page.locator('#enabled > *').first()).toHaveCSS('width', '200px')
      await thumb.focus()
      await page.keyboard.press('ArrowRight')
      await expect(thumb).toHaveAttribute('aria-valuenow', '65')
      await page.keyboard.press('End')
      await page.keyboard.press('ArrowRight')
      await expect(thumb).toHaveAttribute('aria-valuenow', '100')
    })

    test('a number field steps with its buttons and settles within its range', async ({
      page
    }, info) => {
      server = await serveComponent(numberFieldGraph(), framework, info.outputPath('quantity'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const enabled = page.locator('#enabled')
      const field = enabled.getByRole('spinbutton')
      await expect(field).toHaveValue('9')
      await enabled.getByRole('button', { name: 'Increase' }).click()
      await expect(field).toHaveValue('10')
      // A value typed past the maximum settles on it once the field is left.
      await field.fill('42')
      await field.blur()
      await expect(field).toHaveValue('10')
    })

    test('a text field takes its filled look while it has words', async ({ page }, info) => {
      server = await serveComponent(textFieldGraph(), framework, info.outputPath('email'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const field = page.locator('#enabled').getByRole('textbox')
      const root = page.locator('#enabled > *').first()
      await expect(field).toHaveAttribute('placeholder', 'Email')
      await expect(root).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await field.fill('grace@example.com')
      await expect(root).toHaveCSS('background-color', 'rgb(242, 245, 247)')
      await field.fill('')
      await expect(root).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    })

    test('a collapsible shows its content when its trigger opens it', async ({ page }, info) => {
      server = await serveComponent(disclosureGraph(), framework, info.outputPath('disclosure'))
      await page.goto(server.resolvedUrls?.local[0] ?? '')
      const content = page.locator('#enabled [class*="disclosure__content"]')
      await expect(content).toBeHidden()
      await page.locator('#enabled').getByRole('button').click()
      await expect(page.locator('#enabled > [data-state]').first()).toHaveAttribute(
        'data-state',
        'open'
      )
      await expect(content).toBeVisible()
      await expect(content).toHaveCSS('top', '12px')
    })
  })
}
