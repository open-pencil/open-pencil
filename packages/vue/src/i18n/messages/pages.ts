import { params } from '@nanostores/i18n'

export const pageMessageDefaults = {
  newPage: 'New page',
  rename: 'Rename',
  delete: 'Delete',
  deleteConfirmation: params('Delete “{name}”?'),
  deleteDescription: 'Everything on this page is deleted with it. You can undo this.',
  pageName: params('Page {number}'),
  pages: 'Pages',
  goToPage: 'Go to page…',
  recentPage: 'Recent',
  currentPage: 'Current page',
  pageNameLabel: 'Page name'
} as const
