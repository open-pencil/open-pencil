/**
 * Elements a page holds that draw nothing of their own. It imports nothing, so the browser
 * runtime shares it without bringing the importer's parsers into the page.
 */
export const NON_RENDERED_TAGS = new Set([
  'head',
  'link',
  'meta',
  'script',
  'style',
  'template',
  'title'
])
