import type { EditorToolDef } from '@open-pencil/core'

/**
 * The phone toolbar's tools in page order: the Hand tool right after the first tool, so it is on
 * the first page wherever the layout put it, since a finger navigates far more than a pointer.
 */
export function phoneToolOrder(tools: readonly EditorToolDef[]): EditorToolDef[] {
  const hand = tools.find((tool) => tool.key === 'HAND')
  if (!hand) return [...tools]
  const rest = tools.filter((tool) => tool !== hand)
  return [...rest.slice(0, 1), hand, ...rest.slice(1)]
}

/**
 * Splits the phone toolbar's tools into pages that each fit `available` pixels, in order: a page
 * takes tools until the next one would overflow it, so no page needs a sideways swipe. A tool too
 * wide for any page gets a page of its own. Returns the indices of the tools on each page.
 */
export function toolbarPages(
  widths: readonly number[],
  available: number,
  gap: number
): number[][] {
  const pages: number[][] = []
  let page: number[] = []
  let used = 0
  widths.forEach((width, index) => {
    const needed = page.length === 0 ? width : used + gap + width
    if (page.length > 0 && needed > available) {
      pages.push(page)
      page = [index]
      used = width
      return
    }
    page.push(index)
    used = needed
  })
  if (page.length > 0) pages.push(page)
  return pages
}
