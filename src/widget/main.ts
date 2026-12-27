import { createApp } from 'vue'

import '@/app.css'
import DocumentWidget from '@/views/widget/DocumentWidget.vue'

// Entry for the document widget (`pages/widget.html`), which apps that render MCP Apps show under
// a Cloud MCP tool's answer. `bun run build:widget` (`--mode widget`) bundles it into the one HTML document the
// Cloud server serves as the widget's resource; the editor never loads it.
createApp(DocumentWidget).mount('#app')
