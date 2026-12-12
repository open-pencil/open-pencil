import { defineAsyncComponent, h } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import ChatPanelLoadError from './ChatPanelLoadError.vue'

export const ChatPanel = defineAsyncComponent({
  loader: () => import('./ChatPanel.vue'),
  loadingComponent: {
    setup() {
      const common = useMessages('common')
      return () => h('p', { role: 'status' }, common.value.downloading)
    }
  },
  errorComponent: ChatPanelLoadError
})
