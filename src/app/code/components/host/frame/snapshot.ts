import { compact } from 'es-toolkit'

import type { ComponentSnapshot } from '@/app/code/components/host/schema'

/** A sheet's rules as text, or nothing for a sheet that cannot be read. */
function rulesText(sheet: CSSStyleSheet): string {
  if (sheet.disabled) return ''
  try {
    return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
  } catch {
    return ''
  }
}

/**
 * What `root` holds as static markup, with every rule of the frame's stylesheets: those in style
 * elements, rules scripts inserted, and adopted sheets, which apply after the document's own.
 */
export function snapshot(root: Element): ComponentSnapshot {
  const sheets = [...document.styleSheets, ...document.adoptedStyleSheets]
  return { html: root.innerHTML, css: compact(sheets.map(rulesText)).join('\n') }
}
