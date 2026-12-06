<script setup lang="ts">
import { useBehaviour, useListingRole } from '@open-pencil/vue/controls/behaviour'

import BehaviourListingSection from './BehaviourListingSection.vue'
import BehaviourSection from './BehaviourSection.vue'

/**
 * The Behaviour section connected to the selected main component or component set, or, for a
 * layer a menu or select lists, the role it has there.
 */
const behaviour = useBehaviour()
const listing = useListingRole()
</script>

<template>
  <BehaviourSection
    v-if="behaviour.active.value"
    :behaviour="behaviour.behaviour.value"
    @add="behaviour.add"
    @remove="behaviour.remove"
    @bind-value="behaviour.bindValue"
    @bind-text="behaviour.bindText"
    @map-value="behaviour.mapValue"
    @set-number="behaviour.setNumber"
    @bind-part="behaviour.bindPart"
    @bind-states="behaviour.bindStates"
    @map-state="behaviour.mapState"
    @create-text="behaviour.createText"
    @create-variant="behaviour.createVariant"
    @create-part="behaviour.createPart"
    @create-states="behaviour.createStates"
    @add-transition="behaviour.addTransition"
    @remove-transition="behaviour.removeTransition"
    @set-transition="behaviour.setTransition"
    @bind-transition="behaviour.bindTransition"
  />
  <!-- A main component inside another's menu or select has a role there besides its own behaviour. -->
  <BehaviourListingSection
    v-if="listing.role.value"
    :listing="listing.role.value"
    @set-role="listing.setRole"
  />
</template>
