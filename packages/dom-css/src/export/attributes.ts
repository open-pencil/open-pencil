import { find, hastToReact, html, svg } from 'property-information'

/**
 * An attribute's name as React takes it, as hast's JSX runtime names it: a known HTML or SVG
 * attribute by its property (`strokeWidth`, `xlinkHref`, `tabIndex`), with React's own spellings
 * where they differ (`strokeDasharray`); `data-`, `aria-`, and unknown ones, such as SVG's
 * `white-space`, as written.
 */
export function reactAttribute(name: string): string {
  const known = [find(svg, name), find(html, name)].find((info) => info.space)
  return known ? (hastToReact[known.property] ?? known.property) : name
}
