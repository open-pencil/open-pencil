/**
 * Editor actions a read-only document still offers: reading it, selecting, moving around and
 * between pages, previewing, copying, and the canvas's own lifecycle, as Figma keeps while a
 * version is viewed. Every other action changes the document and is refused, so an action added
 * later is refused until it is listed here (`packages/core/tests/editor/read-only.test.ts`).
 */
export const READ_ONLY_ACTIONS: ReadonlySet<string> = new Set([
  // Reads
  'acceptingParent',
  'acceptsChildren',
  'canAddVariant',
  'canCreateComponentFromSelection',
  'canDistributeNodes',
  'canUngroupSelection',
  'canWrapSelectionInSection',
  'collectVariantOptions',
  'findVariantByValues',
  // Applies component edits already made to their instances; it makes none of its own.
  'flushComponentSync',
  'getBoundVariable',
  'getBoundVariableIds',
  'getChildren',
  'getCollection',
  'getCollectionCount',
  'getCollections',
  'getDocumentThumbnail',
  'getComponentPropertyAuthoring',
  'getComponentPropertyBindings',
  'getComponentSetPropertyDefs',
  'getComponentSetVariantConflicts',
  'getDefaultVariantForComponentSet',
  'getExposableInstances',
  'getImage',
  'getInstanceComponentPropertyDefinitions',
  'getInstanceComponentPropertyValue',
  'getLayerTree',
  'getLiveNetwork',
  'getNode',
  'getNodeEditState',
  'getPages',
  'getSelectedNode',
  'getSelectedNodes',
  'getShownStatus',
  'getTextLink',
  'getTextSelectionStyle',
  'getVariable',
  'getVariableCount',
  'getVariablesByType',
  'getVariablesForCollection',
  'getVariantOptionAvailability',
  'getVariantOptions',
  'hitTestAtPoint',
  'isInteractiveEditing',
  'isLayerPending',
  'isPagePending',
  'isStoringShaderFrame',
  'isSyncingComponents',
  'isTopLevel',
  'pageSwitchCount',
  'previewRenameSelected',
  // Recording only: what the edit runs is refused or allowed on its own.
  'asHost',
  'constrainMove',
  'recordEdit',
  'recordEditAsync',
  'resolveColorVariable',
  'resolveNumberVariable',
  'screenToCanvas',
  'selectionSpacing',
  'selectionSpacer',
  'snapshotPage',
  'statusWorkflow',
  'validateComponentSet',
  'variantsToLoad',

  // Selection and hover
  'clearSelection',
  'enterContainer',
  'enterContainerOf',
  'exitContainers',
  'select',
  'selectAll',
  'selectAtPoint',
  'selectChildren',
  'selectInverse',
  'selectNextSibling',
  'selectParent',
  'selectPreviousSibling',
  'setCodeFocusNode',
  'setHoveredNode',
  'setMarquee',
  'setMeasurementMode',
  'setTool',
  'setScaleAnchor',
  'validateEnteredContainer',

  // Canvas overlays that show without changing anything
  'clearDesignIssues',
  'setAutoLayoutHover',
  'setDesignIssueHighlight',
  'setDesignIssueMarkers',
  'setTextMatches',
  'setDropTarget',
  'setGuidePreview',
  'setGuideRedline',
  'setHoveredGuide',
  'setHoveredIssueMarker',
  'setLayoutInsertIndicator',
  'setRenamingLabel',
  'setRotationPreview',
  'setSelectedGuide',
  'setQuickAddHover',
  'setShapeHandleHover',
  'setSnapGuides',
  'setSnapTargets',
  'setMovePolicy',
  'setTransforming',

  // Viewport and pages
  'applyZoom',
  'getViewportSize',
  'setViewportSize',
  'getViewportChrome',
  'setViewportChrome',
  'centerOn',
  'clearPageViewports',
  'commitPageSwitch',
  'focusComponent',
  'goToMainComponent',
  'pan',
  'preparePage',
  'preparePageNodes',
  'loadPageNodes',
  'loadSavedVariants',
  'pageHoldingNode',
  'revealNodes',
  'setZoomAroundPoint',
  'switchPage',
  'switchToNextPage',
  'switchToPreviousPage',
  'viewportFollowing',
  'zoomTo100',
  'zoomToBounds',
  'zoomToFit',
  'zoomToLevel',
  'zoomToNextFrame',
  'zoomToPreviousFrame',
  'zoomToSelection',

  // Slide view
  'focusSlide',
  'focusAdjacentSlide',

  // Preview
  'leaveCanvasView',
  'framePlay',
  'playFrame',
  'resetFrame',
  'resetPlay',
  'startPlay',
  'playMotionState',
  'playTimelineTime',
  'stopFrame',
  'stopPlay',
  'toggleFrameMotion',
  'togglePlay',
  'togglePlayMotion',

  // Motion: watching and scrubbing a timeline; keying it changes the document
  'clearMotionPlayhead',
  'motionView',
  'pauseMotion',
  'playMotion',
  'setMotionPlayhead',

  // Presenting
  'present',
  'presentFrames',
  'presentationScene',
  'presentationTime',
  'presentNext',
  'presentPrevious',
  'presentSlide',
  'stopPresenting',
  'previewBuild',
  'stopBuildPreview',

  // Copying out
  'copySelectionAsJSX',
  'copySelectionAsSVG',
  'copySelectionAsText',
  'prepareCopy',

  // Ending what was in progress
  'cancelGesture',
  'cancelNodePreviews',
  'exitNodeEditMode',
  'flushNudge',
  'penCancel',
  'pencilCancel',

  // Canvas, layout, and document lifecycle
  'beginInteractiveEdit',
  'dispose',
  'drawPageShaderFrames',
  'hasShaderRasterizer',
  'loadFontsForNodes',
  'onEditorEvent',
  'refreshDocumentSettings',
  'refreshVariables',
  'releaseGraphResources',
  'removeCanvasRenderer',
  'reportDrawn',
  'reportPresented',
  'reportProgress',
  'replaceGraph',
  'requestRefresh',
  'requestRender',
  'requestRepaint',
  'runLayoutForNode',
  'setCanvasKit',
  'setNavigationPhase',
  'setHostRestrictions',
  'setReadOnly',
  'setShaderRasterizer',
  'settleMeshFrames',
  'settleShaderFrames',
  'subscribeToGraph',
  'textSelectionChanged'
])

/**
 * Editor actions that reshape a path in vector edit mode, which a host that keeps layers as they
 * are (`layerEdits: 'none'`) still offers, together with undo and redo of what they did. How much
 * of the path they may change is `pathEdits`' to say.
 */
export const PATH_EDIT_ACTIONS: ReadonlySet<string> = new Set([
  'commitNodeEditChanges',
  'enterNodeEditMode',
  'nodeEditAddVertex',
  'nodeEditAlignVertices',
  'nodeEditBendClick',
  'nodeEditBendHandle',
  'nodeEditBreakAtVertex',
  'nodeEditConnectEndpoints',
  'nodeEditDeleteSelected',
  'nodeEditPushHistory',
  'nodeEditRemoveVertex',
  'nodeEditSelectVertex',
  'nodeEditSetHandle',
  'redoAction',
  'setNodeEditNetwork',
  'undoAction'
])

/**
 * Editor actions that move layers within their parents, which a host that lets layers only move
 * (`layerEdits: 'move'`) still offers, together with undo and redo of what they did.
 */
export const MOVE_ACTIONS: ReadonlySet<string> = new Set([
  'commitMove',
  'fitEnclosingGroups',
  'nudgeSelected',
  'redoAction',
  'undoAction'
])

/**
 * Editor actions that reorder a frame's children, which a host that lets layers only move still
 * offers to rearrange the same children, as moving a layer along an auto layout flow does.
 */
export const REORDER_ACTIONS: ReadonlySet<string> = new Set(['setChildOrder'])

/**
 * Editor actions that update any field of a layer, which a host that lets layers only move still
 * offers for a layer's position alone: a drag writes its final position through them.
 */
export const POSITION_ACTIONS: ReadonlySet<string> = new Set(['updateNode', 'updateNodeWithUndo'])
