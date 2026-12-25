import { focusStyles } from '@open-pencil/theme'

/** Creating a Cloud workspace and managing who belongs to it. */
export default {
  slots: {
    stack: 'flex flex-col gap-4',
    inline: 'flex items-center gap-2',
    section: 'flex flex-col gap-2',
    sectionTitle: 'text-2xs font-medium text-muted',
    sent: 'flex flex-col gap-1.5',
    note: 'text-2xs text-muted',
    list: 'flex flex-col divide-y divide-border rounded border border-border',
    row: 'flex items-center gap-3 px-3 py-2',
    person: 'flex min-w-0 flex-1 flex-col',
    personName: 'truncate text-xs text-surface',
    personEmail: 'truncate text-2xs text-muted',
    personDetail: 'text-2xs text-pretty text-muted',
    you: 'ms-1 text-2xs text-muted',
    role: 'shrink-0 text-2xs text-muted',
    roleSelect: 'w-28 shrink-0',
    /** A role in the invite menu, with what it lets someone do on a second line. */
    roleItem: 'h-auto max-w-80 py-1',
    dangerTitle: 'text-2xs font-medium text-error',
    dangerList: 'flex flex-col divide-y divide-error-border rounded border border-error-border',
    dangerRow: 'flex items-center gap-3 px-3 py-2.5',
    dangerDescription: 'text-2xs text-pretty text-muted',
    pendingIcon:
      'flex size-6 shrink-0 items-center justify-center rounded-full bg-panel-field text-muted',
    /** A webhook's row, which opens it. */
    webhookRow: [
      'flex w-full items-center gap-3 px-3 py-2 text-start transition-colors hover:bg-hover',
      focusStyles.ringInset
    ],
    webhookURL: 'truncate font-mono text-xs text-surface',
    /** Whether a webhook sends, as text coloured by `data-state`. */
    webhookState:
      'shrink-0 text-2xs text-muted data-[state=active]:text-success data-[state=paused]:text-warning',
    webhookHeader: 'flex items-start gap-2',
    webhookActions: 'flex flex-wrap items-center gap-2',
    /** The events a webhook hears about, a group to a column where there is room. */
    eventGroups: 'grid grid-cols-1 gap-3 @md/webhook-form:grid-cols-2',
    eventGroup: 'flex flex-col gap-1.5',
    eventGroupTitle: 'text-2xs font-medium text-surface',
    eventChoice: 'flex items-center gap-2 text-xs text-surface',
    /** An option of the events above it, set apart from them. */
    eventOption: 'mt-1 flex items-start gap-2 text-xs text-surface has-disabled:text-muted',
    switchRow: 'flex items-start justify-between gap-3',
    formActions: 'flex items-center justify-end gap-2',
    secret: 'flex flex-col gap-2',
    /** A delivery's status, coloured by `data-status`. */
    deliveryStatus:
      'text-muted data-[status=delivered]:text-success data-[status=failed]:text-error',
    deliveryCode: 'font-mono text-2xs',
    /** A delivery's status with what the receiver answered under it. */
    deliveryOutcome: 'flex flex-col',
    deliveryResponse: 'max-w-28 truncate font-mono text-2xs text-muted'
  }
} as const
