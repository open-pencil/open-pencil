import type { createComponentActions } from '#core/editor/components'
import type { createPageActions } from '#core/editor/pages'
import type { createSelectionActions } from '#core/editor/selection'
import type { createStructureActions } from '#core/editor/structure'

type ComponentActions = ReturnType<typeof createComponentActions>
type PageActions = ReturnType<typeof createPageActions>
type SelectionActions = ReturnType<typeof createSelectionActions>
type StructureActions = ReturnType<typeof createStructureActions>

export function createComponentBridge(
  components: ComponentActions,
  selection: SelectionActions,
  structure: StructureActions,
  pages: PageActions
) {
  return {
    canCreateComponentFromSelection: () =>
      components.canCreateComponentFrom(selection.getSelectedNodes()),
    createComponentFromSelection: () =>
      components.createComponentFromSelection(
        selection.getSelectedNodes(),
        structure.wrapSelectionInContainer
      ),
    createComponentSetFromComponents: () =>
      components.createComponentSetFromComponents(
        selection.getSelectedNodes(),
        structure.wrapSelectionInContainer
      ),
    createInstanceFromComponent: components.createInstanceFromComponent,
    detachInstance: () => components.detachInstance(selection.getSelectedNode()),
    focusComponent: (componentId: string) =>
      components.focusComponent(componentId, pages.switchPage),
    goToMainComponent: () =>
      components.goToMainComponent(selection.getSelectedNode(), pages.switchPage),
    getComponentSetPropertyDefs: components.getComponentSetPropertyDefs,
    createSlot: () => components.createSlot(selection.getSelectedNodes()),
    convertToSlot: components.convertToSlot,
    updateSlot: components.updateSlot,
    removeSlot: components.removeSlot,
    setBehaviour: components.setBehaviour,
    setListingPart: components.setListingPart,
    addBehaviourText: components.addBehaviourText,
    addBehaviourVariant: components.addBehaviourVariant,
    addBehaviourPart: components.addBehaviourPart,
    addBehaviourStates: components.addBehaviourStates,
    addPropertyDefinition: components.addPropertyDefinition,
    removePropertyDefinition: components.removePropertyDefinition,
    renamePropertyDefinition: components.renamePropertyDefinition,
    reorderPropertyDefinitions: components.reorderPropertyDefinitions,
    renameVariantValue: components.renameVariantValue,
    reorderVariantValues: components.reorderVariantValues,
    setVariantPropertyValue: components.setVariantPropertyValue,
    collectVariantOptions: components.collectVariantOptions,
    findVariantByValues: components.findVariantByValues,
    getDefaultVariantForComponentSet: components.getDefaultVariantForComponentSet,
    getComponentSetVariantConflicts: components.getComponentSetVariantConflicts,
    validateComponentSet: components.validateComponentSet,
    getVariantOptionAvailability: components.getVariantOptionAvailability,
    switchInstanceVariant: components.switchInstanceVariant,
    variantsToLoad: components.variantsToLoad,
    loadSavedVariants: components.loadSavedVariants,
    canAddVariant: components.canAddVariant,
    addVariant: components.addVariant,
    duplicateVariant: components.duplicateVariant,
    getVariantOptions: components.getVariantOptions,
    addVariantValue: components.addVariantValue,
    removeVariantValue: components.removeVariantValue,
    removeVariant: components.removeVariant,
    getInstanceComponentPropertyDefinitions: components.getInstanceComponentPropertyDefinitions,
    getInstanceComponentPropertyValue: components.getInstanceComponentPropertyValue,
    setInstanceComponentProperty: components.setInstanceComponentProperty,
    getComponentPropertyAuthoring: components.getComponentPropertyAuthoring,
    getComponentPropertyBindings: components.getComponentPropertyBindings,
    getExposableInstances: components.getExposableInstances,
    createComponentProperty: components.createComponentProperty,
    exposeComponentProperty: components.exposeComponentProperty,
    bindComponentProperty: components.bindComponentProperty,
    renameComponentProperty: components.renameComponentProperty,
    setComponentPropertyDefault: components.setComponentPropertyDefault,
    deleteComponentProperty: components.deleteComponentProperty,
    moveComponentProperty: components.moveComponentProperty,
    setInstanceExposed: components.setInstanceExposed,
    resetSlot: components.resetSlot,
    clearSlot: components.clearSlot,
    addInstanceToSlot: components.addInstanceToSlot
  }
}
