/** The workspace does not exist, or the person is not a member of it. */
export class WorkspaceNotFoundError extends Error {
  constructor() {
    super('Workspace not found')
    this.name = 'WorkspaceNotFoundError'
  }
}

/** Only a workspace's administrators may do this. */
export class WorkspaceForbiddenError extends Error {
  constructor() {
    super('Workspace administrators only')
    this.name = 'WorkspaceForbiddenError'
  }
}

/** The change would leave a workspace with members but no administrator. */
export class WorkspaceLastAdminError extends Error {
  constructor() {
    super('A workspace needs an administrator')
    this.name = 'WorkspaceLastAdminError'
  }
}

/**
 * A workspace still holds documents: live ones, or deleted ones kept until cleanup removes their
 * files, which deleting the workspace now would leave behind in object storage.
 */
export class WorkspaceNotEmptyError extends Error {
  constructor(readonly reason: 'documents' | 'pending-cleanup') {
    super('Workspace still holds documents')
    this.name = 'WorkspaceNotEmptyError'
  }
}

/** The person invited already belongs to the workspace. */
export class WorkspaceAlreadyMemberError extends Error {
  constructor() {
    super('Already a member of this workspace')
    this.name = 'WorkspaceAlreadyMemberError'
  }
}

/** The invitation is unknown, used, withdrawn, expired, or meant for someone else. */
export class WorkspaceInvitationInvalidError extends Error {
  constructor() {
    super('Workspace invitation is not valid')
    this.name = 'WorkspaceInvitationInvalidError'
  }
}
