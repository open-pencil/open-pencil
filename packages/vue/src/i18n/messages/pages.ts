import { params } from '@nanostores/i18n'

export const pageMessageDefaults = {
  newPage: 'New page',
  newFolder: 'New folder',
  folderNameLabel: 'Folder name',
  removeFolder: 'Remove folder, keep contents',
  groupPages: 'Group selected pages',
  searchPages: 'Search pages',
  rename: 'Rename',
  delete: 'Delete',
  pageName: params('Page {number}'),
  pages: 'Pages',
  goToPage: 'Go to page…',
  recentPage: 'Recent',
  currentPage: 'Current page',
  pageNameLabel: 'Page name'
} as const
