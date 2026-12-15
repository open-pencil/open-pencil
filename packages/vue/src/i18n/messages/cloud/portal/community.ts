import { params } from '@nanostores/i18n'

/** Messages of the Cloud server's pages for the server's community gallery pages. */
export const communityPortalMessageDefaults = {
  communityTitle: 'Community',
  communityDescription: 'Files to open, explore, and copy into your own workspace.',
  communityEmpty: 'Nothing has been published here yet.',
  communityNoDesigns: 'No designs here yet.',
  communityNoBoards: 'No boards here yet.',
  communityNoSlides: 'No slides here yet.',
  communityAllFiles: 'All files',
  communityOpenInBrowser: 'Open in browser',
  communityOpenInDesktop: 'Open in desktop app',
  communityUpdated: params('Updated {date}'),
  communityOpen: 'Open',
  communityOpenVersion: params('Open {name}'),
  communityMore: 'More from the community',
  communityLicense: 'License',
  communityCredits: 'Made from',
  communityCreditAuthor: params('by {author}'),
  siteTagline: 'The open-source design editor. Open your Figma files, own your work.',
  siteProduct: 'Product',
  siteResources: 'Resources',
  siteLegal: 'Legal',
  siteDocs: 'Docs',
  siteCloudDocs: 'Cloud docs',
  siteDownload: 'Download',
  siteLicense: 'Released under the MIT License.',
  siteCopyright: params('© {year} OpenPencil'),
  sitePoweredBy: 'Powered by OpenPencil',
  siteSourceCode: 'Source code',
  communityNotFoundTitle: 'This file isn’t here anymore',
  communityNotFoundDescription: 'It may have been taken down. See what else is in the community.'
} as const
