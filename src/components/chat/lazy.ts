import { defineAsyncComponent } from 'vue'

export const ChatPanel = defineAsyncComponent(() => import('./ChatPanel.vue'))
