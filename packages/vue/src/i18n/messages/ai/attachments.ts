import { params } from '@nanostores/i18n'

/** Images attached to a chat message: adding them, why one is refused, and their previews. */
export const attachmentMessageDefaults = {
  attachImages: 'Attach images',
  removeImageAttachment: params('Remove image {name}'),
  dropImagesToAttach: 'Drop images to attach',
  dropImagesAfterReply: 'Attach images after the reply',
  dropImagesLimit: params('Up to {count} images per message'),
  viewAttachment: params('View attachment {name}'),
  attachmentPreview: 'Attachment preview',
  closeAttachmentPreview: 'Close attachment preview',
  attachmentImageType: 'Choose a PNG, JPEG, or WebP image.',
  attachmentImageSize: 'Images must be 20 MB or smaller.'
} as const
