import { focusStyles } from '@open-pencil/theme'

/**
 * The Motion timeline under the canvas: a toolbar beside the ruler, then a row per animated layer,
 * preset, and keyed field, each a header beside its lane. Lanes and the ruler run left to right
 * whatever the reading direction, as time on the canvas's own axis does.
 */
export default {
  slots: {
    root: 'flex min-h-0 flex-1 flex-col border-t border-border bg-panel text-2xs text-surface select-none',
    bar: 'flex h-9 shrink-0 items-stretch border-b border-border',
    toolbar: 'flex w-(--timeline-heads) shrink-0 items-center gap-1 border-e border-border px-2',
    spacer: 'flex-1',
    timecode:
      'flex h-6 items-center rounded bg-input px-2 font-mono text-2xs text-surface tabular-nums',
    timecodeUnit: 'ms-1 text-muted',
    ruler: 'relative min-w-0 flex-1 overflow-hidden',
    slider: 'absolute inset-y-0 cursor-ew-resize touch-none',
    track: 'absolute inset-0',
    tick: 'absolute top-0 h-1.5 w-px bg-border',
    tickLabel: 'absolute top-3 -translate-x-1/2 text-2xs text-muted tabular-nums',
    playhead: ['top-0 block h-3 w-2.5 rounded-b-sm bg-accent', focusStyles.ringStrong],
    zoom: 'flex shrink-0 items-center gap-0.5 border-s border-border px-1.5',
    body: 'relative flex min-h-0 flex-1 overflow-x-hidden overflow-y-auto',
    tree: 'relative min-w-0 flex-1',
    row: ['group/row grid grid-cols-[var(--timeline-heads)_minmax(0,1fr)]', focusStyles.ringInset],
    head: 'flex h-7 min-w-0 items-center gap-1 border-e border-border pe-1.5 ps-7 text-muted group-data-current/row:bg-white/5 group-data-current/row:text-surface',
    layerHead: 'ps-1.5 text-surface',
    disclosure: 'flex size-4 shrink-0 items-center justify-center text-muted',
    disclosureIcon:
      'size-3 transition-transform group-data-expanded/row:rotate-90 rtl:group-data-expanded/row:-rotate-90 motion-reduce:transition-none',
    layerIcon: 'size-3 shrink-0 text-muted',
    name: 'min-w-0 flex-1 truncate',
    keyMark:
      'mx-0.5 size-2 shrink-0 rotate-45 border border-muted data-on:border-surface data-on:bg-surface',
    value: 'w-10 shrink-0 text-end text-muted tabular-nums',
    lane: 'relative h-7 overflow-hidden group-data-current/row:bg-white/5',
    layerBar: 'absolute top-1.5 h-4 rounded bg-white/10 group-data-current/row:bg-accent',
    presetBar: [
      'absolute top-1 flex h-5 cursor-grab items-center justify-center rounded border border-white/15 bg-white/5 text-2xs text-surface active:cursor-grabbing',
      'data-picked:border-accent data-picked:bg-accent data-picked:text-on-accent',
      focusStyles.ring
    ],
    // A handle's grip is wider than the line it draws, so an edge is easy to take hold of.
    presetHandleStart: [
      'absolute inset-y-0 inset-s-0 w-2 cursor-ew-resize',
      'before:absolute before:inset-s-1 before:top-1/2 before:h-2.5 before:w-px before:-translate-y-1/2 before:bg-current before:opacity-60'
    ],
    presetHandleEnd: [
      'absolute inset-y-0 inset-e-0 w-2 cursor-ew-resize',
      'before:absolute before:inset-e-1 before:top-1/2 before:h-2.5 before:w-px before:-translate-y-1/2 before:bg-current before:opacity-60'
    ],
    trackLine: 'absolute top-1/2 h-px -translate-y-1/2 bg-muted/60',
    segment: ['absolute top-1/2 h-3 -translate-y-1/2', focusStyles.ring],
    segmentBadge:
      'pointer-events-none absolute top-1/2 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded bg-accent text-on-accent',
    keyframe: [
      'absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-grab border border-surface bg-panel active:cursor-grabbing',
      'data-picked:border-accent data-picked:bg-accent',
      focusStyles.ring
    ],
    // Over the lanes only, left to right like them, so the playhead lines up in either direction.
    lanesOverlay: 'pointer-events-none absolute inset-y-0 inset-e-0 inset-s-(--timeline-heads)',
    playheadLine: 'absolute inset-y-0 w-px bg-accent',
    settings: 'flex flex-col gap-2 text-2xs',
    settingsTitle: 'font-semibold text-surface',
    settingsRow: 'flex items-center justify-between gap-3',
    settingsLabel: 'text-muted',
    // The Motion tab beside the timeline.
    animation: 'flex min-w-0 flex-1 items-center gap-2 text-start text-2xs text-surface',
    animationIcon: 'size-3 shrink-0 text-muted',
    animationName: 'truncate',
    facts: 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 px-3 pb-2 text-2xs',
    factLabel: 'text-muted',
    factValue: 'text-end text-surface tabular-nums',
    easing: 'p-3',
    fieldRows: 'flex flex-col gap-1.5',
    // A field's keyframe button: filled on a keyframe at the playhead, tinted while keyed elsewhere.
    keyButton: 'group/key text-muted data-[key=keyed]:text-accent data-[key=on]:text-accent',
    keyIcon: 'size-3 group-data-[key=on]/key:*:fill-current'
  }
} as const
