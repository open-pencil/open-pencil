import type {
  CloudUserProfile,
  CollaborationTicket,
  CommitUploadRequest,
  CreateDocumentRequest,
  CreateUploadInput,
  DocumentAccess,
  DocumentDownload,
  DocumentSummary,
  SharedDocument,
  TrashedDocument,
  UpdateDocumentInput
} from '#cloud/contract'

import { TREE_FORMAT } from '@open-pencil/collab'

import type { CloudContractClient } from './contract'

export type CloudUpload = Awaited<ReturnType<CloudContractClient['documents']['createUpload']>>

/** Documents: listing and creating them, Trash, downloads, uploads, and collaboration tickets. */
export function createDocumentRequests(
  contract: CloudContractClient['documents'],
  sharing: CloudContractClient['sharing']
) {
  return {
    async getUserProfile(documentId: string, userId: string): Promise<CloudUserProfile | null> {
      return (await sharing.userProfile({ params: { documentId, userId } })).user
    },
    /** Documents shared with the person directly, outside their workspaces. */
    async listSharedDocuments(): Promise<SharedDocument[]> {
      return (await contract.listShared()).documents
    },
    async listDocuments(workspaceId: string): Promise<DocumentSummary[]> {
      return (await contract.list({ params: { workspaceId } })).documents
    },
    async createDocument(
      workspaceId: string,
      input: CreateDocumentRequest
    ): Promise<DocumentSummary> {
      return (await contract.create({ params: { workspaceId }, body: input })).document
    },
    /** Documents in Trash the person may restore, across their workspaces, newest first. */
    async listTrash(): Promise<TrashedDocument[]> {
      return (await contract.listTrash()).documents
    },
    async restoreDocument(documentId: string): Promise<void> {
      await contract.restore({ params: { documentId } })
    },
    /** Deletes a document in Trash for good. */
    async purgeDocument(documentId: string): Promise<void> {
      await contract.purge({ params: { documentId } })
    },
    /** Sets a document's description, or with null clears it. */
    async updateDocument(documentId: string, input: UpdateDocumentInput): Promise<void> {
      await contract.update({ params: { documentId }, body: input })
    },
    async deleteDocument(documentId: string): Promise<void> {
      await contract.remove({ params: { documentId } })
    },
    async getDocument(documentId: string): Promise<DocumentDownload> {
      return (await contract.download({ params: { documentId } })).document
    },
    /** What a document is, without its file; one nobody has saved yet has no revision. */
    async getDocumentSummary(documentId: string): Promise<DocumentSummary> {
      return (await contract.summary({ params: { documentId } })).document
    },
    async getDocumentAccess(documentId: string): Promise<DocumentAccess> {
      return (await contract.access({ params: { documentId } })).access
    },
    async getCollaborationTicket(documentId: string): Promise<CollaborationTicket> {
      return (
        await sharing.collaborationTicket({
          params: { documentId },
          body: { treeFormat: TREE_FORMAT }
        })
      ).ticket
    },
    async createUpload(documentId: string, input: CreateUploadInput): Promise<CloudUpload> {
      return contract.createUpload({ params: { documentId }, body: input })
    },
    async commitUpload(uploadId: string, input: CommitUploadRequest): Promise<DocumentSummary> {
      return (await contract.commitUpload({ params: { uploadId }, body: input })).document
    }
  }
}
