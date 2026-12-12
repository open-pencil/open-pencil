import { count } from '@nanostores/i18n'

/** Messages for the component browser: a library's components, tried out before inserting. */
export const libraryBrowserMessageDefaults = {
  title: 'Components',
  openBrowser: 'Browse components',
  exploreComponent: 'Explore component',
  browseLibrary: 'Browse library',
  libraries: 'Libraries',
  thisFile: 'This file',
  stage: 'Preview',
  playground: 'Playground',
  variants: 'Variants',
  resetProperties: 'Reset properties',
  noComponents: 'No components',
  noMatchingComponents: 'No components match',
  loadingLibrary: 'Loading library…',
  componentCount: count({ one: '{count} component', many: '{count} components' }),
  variantCount: count({ one: '{count} variant', many: '{count} variants' })
}
