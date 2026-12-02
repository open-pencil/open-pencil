/**
 * The Motion tab beside the timeline: the selected layer's animations, its fields at the
 * playhead with their keyframe buttons, and the pages for a picked easing or preset.
 */
export default {
  slots: {
    root: 'flex min-h-0 flex-1 flex-col overflow-y-auto',
    animation: 'flex min-w-0 flex-1 items-center gap-2 text-start text-2xs text-surface',
    animationIcon: 'size-3 shrink-0 text-muted',
    animationName: 'truncate',
    facts: 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-3 pb-2 text-2xs',
    factLabel: 'text-muted',
    factValue: 'text-end text-surface tabular-nums',
    fieldRows: 'flex flex-col gap-1.5',
    // A field's keyframe button: filled on a keyframe at the playhead, tinted while keyed elsewhere.
    keyButton: 'group/key text-muted data-[key=keyed]:text-accent data-[key=on]:text-accent',
    keyIcon: 'size-3 group-data-[key=on]/key:*:fill-current'
  }
} as const
