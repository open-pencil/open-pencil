<script setup lang="ts">
import { computed, ref } from 'vue'

import { getNodeEditCapability, resolveEditorProfile } from '@open-pencil/core'
import { isGeneratedFrame, layerMoves, layerResizes } from '@open-pencil/scene-graph/generated'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useEditorEvent } from '@open-pencil/vue/editor/events'
import { useSelectionState } from '@open-pencil/vue/editor/selection-state'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import { openVariablesDialog } from '@/app/editor/tokens/dialog'
import { openLibraryReview, useLibraryService } from '@/app/libraries'
import { openLibraryBrowser } from '@/app/libraries/browser/request'
import { instanceCommunityLibrary } from '@/app/libraries/main-component'
import CodeComponentSection from '@/components/code-component/CodeComponentSection.vue'
import CodeLinkSection from '@/components/code-component/CodeLinkSection.vue'
import RenderedLayerPanel from '@/components/code-component/RenderedLayerPanel.vue'
import ConnectorSection from '@/components/figjam/connector/ConnectorSection.vue'
import ShapeWithTextSection from '@/components/figjam/shape-with-text/ShapeWithTextSection.vue'
import StickySection from '@/components/figjam/sticky/StickySection.vue'
import { COMPONENT_TYPES, sceneNodeIcon } from '@/components/icons'
import SpecSection from '@/components/spec/SpecSection.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'

import AppearanceSection from './properties/AppearanceSection.vue'
import BehaviourPanel from './properties/component-properties/behaviour/BehaviourPanel.vue'
import ComponentPropertiesSection from './properties/component-properties/ComponentPropertiesSection.vue'
import ComponentPropertyListSection from './properties/component-properties/ComponentPropertyListSection.vue'
import InstanceUpdateAction from './properties/component-properties/instance-update/InstanceUpdateAction.vue'
import PropertyBindButton from './properties/component-properties/PropertyBindButton.vue'
import PropertyBoundField from './properties/component-properties/PropertyBoundField.vue'
import SlotAuthoringSection from './properties/component-properties/slot/SlotAuthoringSection.vue'
import { usePropertyBinding } from './properties/component-properties/usePropertyBinding'
import VariantAuthoringSection from './properties/component-properties/variant/VariantAuthoringSection.vue'
import ComponentsSection from './properties/ComponentsSection.vue'
import ConstraintsSection from './properties/constraints/ConstraintsSection.vue'
import DocumentSection from './properties/DocumentSection.vue'
import EffectsSection from './properties/EffectsSection.vue'
import ExportSection from './properties/ExportSection.vue'
import FillSection from './properties/FillSection.vue'
import FramePresetSelect from './properties/frame-presets/FramePresetSelect.vue'
import FramePresetsSection from './properties/frame-presets/FramePresetsSection.vue'
import IconSection from './properties/IconSection.vue'
import LayerTypeMenu from './properties/LayerTypeMenu.vue'
import LayoutGridSection from './properties/layout/guides/LayoutGridSection.vue'
import LayoutSection from './properties/layout/LayoutSection.vue'
import LottieSection from './properties/LottieSection.vue'
import MaskSection from './properties/MaskSection.vue'
import PageSection from './properties/PageSection.vue'
import RetainedPanel from './properties/panel/RetainedPanel.vue'
import PositionSection from './properties/PositionSection.vue'
import ScaleSection from './properties/ScaleSection.vue'
import SelectionColorsSection from './properties/selection/SelectionColorsSection.vue'
import SelectionLayoutSection from './properties/selection/SelectionLayoutSection.vue'
import SelectionActionsControl from './properties/SelectionActionsControl.vue'
import StatusesSection from './properties/status/StatusesSection.vue'
import StatusSection from './properties/status/StatusSection.vue'
import StrokeSection from './properties/stroke/StrokeSection.vue'
import TextContentControl from './properties/text-content/TextContentControl.vue'
import TextContentSection from './properties/text-content/TextContentSection.vue'
import TypographySection from './properties/TypographySection.vue'
import VariablesSection from './properties/VariablesSection.vue'
import SlideSizeSection from './slides/SlideSizeSection.vue'

const store = useEditorStore()
const libraryService = useLibraryService()
const activeTool = computed(() => store.state.activeTool)
const { selectedNode: node, selectedCount: multiCount } = useSelectionState()
const swapBinding = usePropertyBinding('INSTANCE_SWAP')
const swapLinked = computed(() => !!swapBinding.definition.value)
const showBooleanOperations = computed(() => multiCount.value >= 2)
const { getCommand } = useEditorCommands()
const goToMainComponent = getCommand('selection.goToMainComponent')
const detachInstance = getCommand('selection.detachInstance')
const isComponentType = computed(() => {
  const type = node.value?.type
  return type ? COMPONENT_TYPES.has(type) : false
})
// A library's components are edited in the library, so Add variant has nothing to change here.
const canAddVariant = computed(
  () => !!node.value && getNodeEditCapability(store.graph, node.value.id).editable
)
const selectedIcon = computed(() => (node.value ? sceneNodeIcon(node.value) : undefined))
function openSelectedInstanceReview() {
  const instance = node.value
  if (instance?.type !== 'INSTANCE' || !instance.componentId) return
  const component = store.graph.getNode(instance.componentId)
  const identity = component?.librarySource?.identity
  if (!identity) return
  openLibraryReview({
    libraryId: identity.libraryId,
    assetKey: identity.assetKey,
    instanceIds: [instance.id],
    initialInstanceId: instance.id
  })
}
const LAYOUT_GUIDE_TYPES = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE'])
// Figma offers layout guides while every selected layer is a frame.
const supportsLayoutGuides = useSceneComputed(() => {
  const nodes = store.getSelectedNodes()
  return nodes.length > 0 && nodes.every((selected) => LAYOUT_GUIDE_TYPES.has(selected.type))
})
// Sticky notes, shapes, and connectors keep FigJam's fixed choices, which their own sections
// offer, so a selection holding one offers no free-form appearance, type, fill, stroke, or effects.
const freeStyle = useSceneComputed(() =>
  store.getSelectedNodes().every((selected) => !isGeneratedFrame(selected))
)
const filmstrip = computed(() => resolveEditorProfile(store.state).filmstrip)
const selectionMoves = useSceneComputed(() => store.getSelectedNodes().every(layerMoves))
const panels = useMessages('panels')
const libraryMessages = useMessages('panels/libraries')
// Library bindings are no reactive state, so a change to them, such as a file located for the
// library, is counted here for what reads them.
const librariesChanged = ref(0)
useEditorEvent('document:libraries-changed', () => librariesChanged.value++)
/** A community library's instance views its library, which has no file to go to. */
const communityLibrary = computed(() => {
  void librariesChanged.value
  return node.value?.type === 'INSTANCE' ? instanceCommunityLibrary(store, node.value.id) : null
})
</script>

<template>
  <!-- Frame tool presets replace selection properties, matching Figma. -->
  <div v-if="activeTool === 'FRAME'" class="flex-1 overflow-x-hidden overflow-y-auto pb-4">
    <FramePresetsSection />
  </div>

  <!-- A layer a code component rendered is read, not edited. -->
  <RenderedLayerPanel v-else-if="store.state.inspecting && multiCount === 1 && node" :node="node" />

  <!-- Multi-select summary -->
  <div
    v-else-if="multiCount > 1"
    data-test-id="design-panel-multi"
    class="flex-1 overflow-x-hidden overflow-y-auto pb-4"
  >
    <PanelHeader>
      <template #icon>
        <icon-lucide-layers-3 class="size-3.5" aria-hidden="true" />
      </template>
      <span role="heading" aria-level="2">
        {{ panels.selectedCount({ count: String(multiCount) }) }}
      </span>
      <template #actions>
        <SelectionActionsControl :show-boolean-operations="showBooleanOperations" />
      </template>
    </PanelHeader>
    <StatusSection />
    <ComponentPropertiesSection />
    <!-- A deck places and sizes its slides. -->
    <template v-if="selectionMoves">
      <PositionSection />
      <ConstraintsSection />
      <SelectionLayoutSection />
    </template>
    <ScaleSection v-if="activeTool === 'SCALE'" />
    <template v-if="freeStyle">
      <AppearanceSection />
      <TypographySection />
      <FillSection />
      <StrokeSection />
      <EffectsSection />
      <SelectionColorsSection />
    </template>
    <LayoutGridSection v-if="supportsLayoutGuides" />
    <ExportSection />
  </div>

  <!-- Single selection: retain one paused subtree while frame presets are shown. -->
  <RetainedPanel
    :active="activeTool !== 'FRAME' && multiCount === 1 && !!node && !store.state.inspecting"
  >
    <div
      v-if="node"
      data-test-id="design-panel-single"
      class="flex-1 overflow-x-hidden overflow-y-auto pb-4"
    >
      <PanelHeader :component="isComponentType">
        <template #icon>
          <LayerTypeMenu
            v-if="node.type === 'FRAME' || node.type === 'GROUP' || node.type === 'SECTION'"
            :node="node"
            :icon="selectedIcon"
          />
          <Tip v-else :label="node.type">
            <span role="img" :aria-label="node.type" class="contents">
              <component :is="selectedIcon" class="size-3.5" />
            </span>
          </Tip>
        </template>
        <span role="heading" aria-level="2" class="min-w-0">
          <!-- A swap linked to a property shows the property in place of the layer, as Figma does. -->
          <PropertyBoundField v-if="swapLinked" field="INSTANCE_SWAP" compact />
          <template v-else>{{ node.name }}</template>
        </span>
        <template #actions>
          <IconButton
            v-if="node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'"
            :label="panels.addVariant"
            data-test-id="add-variant"
            :disabled="!canAddVariant"
            @click="store.addVariant(node.id)"
          >
            <icon-lucide-diamond-plus class="size-3.5" />
          </IconButton>
          <PropertyBindButton v-if="node.type === 'INSTANCE'" field="INSTANCE_SWAP" />
          <TextContentControl v-if="node.type === 'TEXT'" :node-id="node.id" :text="node.text" />
          <InstanceUpdateAction
            v-if="node.type === 'INSTANCE'"
            :node="node"
            :editor="store"
            :service="libraryService"
            @review="openSelectedInstanceReview"
          />
          <SelectionActionsControl />
          <template v-if="node.type === 'INSTANCE'">
            <IconButton
              v-if="communityLibrary"
              :label="libraryMessages.viewLibraryInCommunity"
              data-test-id="instance-view-library"
              @click="openLibraryBrowser({ libraryId: communityLibrary })"
            >
              <icon-lucide-library class="size-3.5" />
            </IconButton>
            <IconButton
              v-else
              :label="goToMainComponent.label"
              data-test-id="instance-go-to-main"
              @click="goToMainComponent.run()"
            >
              <icon-lucide-crosshair class="size-3.5" />
            </IconButton>
            <IconButton
              :label="detachInstance.label"
              data-test-id="instance-detach"
              @click="detachInstance.run()"
            >
              <icon-lucide-unlink class="size-3.5" />
            </IconButton>
          </template>
        </template>
      </PanelHeader>

      <TextContentSection v-if="node.type === 'TEXT'" :node-id="node.id" />
      <StatusSection />
      <ComponentPropertiesSection
        v-if="node.type === 'INSTANCE'"
        explorable
        @explore="openLibraryBrowser({ instanceId: node.id })"
      />
      <VariantAuthoringSection
        v-if="
          node.type === 'COMPONENT_SET' ||
          (node.type === 'COMPONENT' &&
            node.parentId &&
            store.graph.getNode(node.parentId)?.type === 'COMPONENT_SET')
        "
      />

      <ComponentPropertyListSection />
      <SlotAuthoringSection />
      <!-- A main component's behaviour, or the role a layer has in a menu's or select's listing. -->
      <BehaviourPanel />
      <CodeLinkSection
        v-if="node.type === 'COMPONENT' || node.type === 'COMPONENT_SET'"
        :key="node.id"
        :node-id="node.id"
      />

      <!-- Presets size artboards; an icon is a glyph. -->
      <FramePresetSelect v-if="node.type === 'FRAME' && !readIcon(node)" />

      <IconSection />
      <LottieSection />
      <StickySection />
      <SpecSection v-if="node.type === 'SPEC'" :node-id="node.id" />
      <CodeComponentSection
        v-if="node.type === 'COMPONENT_RENDER'"
        :key="node.id"
        :node-id="node.id"
      />
      <ShapeWithTextSection />
      <ConnectorSection />
      <!-- A connector is placed and shaped by its ends, and styled by its line; a deck places its slides. -->
      <template v-if="node.type !== 'CONNECTOR' && layerMoves(node)">
        <PositionSection />
        <ConstraintsSection />
        <!-- A sticky note's size follows its text and its scale; Figma leaves W and H read-only. -->
        <LayoutSection v-if="layerResizes(node)" />
      </template>
      <ScaleSection v-if="activeTool === 'SCALE'" />
      <template v-if="freeStyle">
        <AppearanceSection />
        <MaskSection />
        <TypographySection v-if="node.type === 'TEXT'" />
        <FillSection />
        <StrokeSection />
        <EffectsSection />
        <SelectionColorsSection />
      </template>
      <LayoutGridSection v-if="supportsLayoutGuides" />

      <ExportSection />
    </div>
  </RetainedPanel>

  <div
    v-if="activeTool !== 'FRAME' && multiCount <= 1 && !node"
    data-test-id="design-panel-empty"
    class="flex-1 overflow-x-hidden overflow-y-auto pb-4"
  >
    <PageSection />
    <SlideSizeSection v-if="filmstrip" />
    <VariablesSection @open-dialog="openVariablesDialog(store)" />
    <ComponentsSection @open-browser="openLibraryBrowser()" />
    <StatusesSection />
    <DocumentSection />
    <ExportSection />
  </div>
</template>
