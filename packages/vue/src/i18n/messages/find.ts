import { params } from '@nanostores/i18n'

export const findMessageDefaults = {
  title: 'Find and replace',
  find: 'Find',
  replaceWith: 'Replace with',
  options: 'Find options',
  kindAll: 'All',
  kindText: 'Text',
  kindFrame: 'Frame / Group',
  kindComponent: 'Component',
  kindInstance: 'Instance',
  kindImage: 'Image',
  kindShape: 'Shape',
  kindOther: 'Other',
  matchCase: 'Match case',
  wholeWord: 'Whole word',
  scope: 'Search in',
  scopePage: 'This page',
  scopeDocument: 'All pages',
  next: 'Next match',
  previous: 'Previous match',
  count: params('{current} of {total}'),
  noMatches: 'No matches',
  loading: 'Loading pages…',
  replace: 'Replace',
  replaceAll: 'Replace all',
  replaced: params('Replaced: {count}')
} as const
