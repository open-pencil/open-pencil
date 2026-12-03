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
