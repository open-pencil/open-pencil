import type { Page } from '@playwright/test'

import type * as CatalogModule from '@/app/ai/models/catalog/index'
import type * as ModelsModule from '@/app/ai/models/index'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'

import { credential } from '#tests/helpers/ai/chatgpt'
import { pageModule } from '#tests/helpers/runner/browser/handle'

/** The Design model `seedChatGPTDesignModel` saves, as the model list and the picker name it. */
export const CHATGPT_DESIGN_MODEL = 'ChatGPT design'

/**
 * Saves a Design model on a ChatGPT sign-in of the given plan, as Settings saves one, and makes
 * it the Design model.
 */
export async function seedChatGPTDesignModel(page: Page, plan: string): Promise<void> {
  const models = await pageModule<typeof ModelsModule>(page, '/src/app/ai/models/index.ts')
  const catalog = await pageModule<typeof CatalogModule>(
    page,
    '/src/app/ai/models/catalog/index.ts'
  )
  // The first model the picker offers for the provider.
  const firstModelID = await catalog
    .evaluateHandle(async (catalog) => {
      const first = (await catalog.listCatalogModels('chatgpt'))[0]
      if (!first) throw new Error('The catalog lists no ChatGPT model')
      return first.id
    })
    .then((id) => id.jsonValue())
  // The stored sign-in, as Settings writes it.
  const key = serializeChatGPTCredential(credential({ plan }))
  await models.evaluateHandle(
    async (models, { firstModelID, key, name }) => {
      const draft = models.createModelProfileDraft()
      draft.name = name
      draft.providerID = 'chatgpt'
      draft.modelID = firstModelID
      draft.capabilities = ['tools', 'vision']
      const profile = models.saveModelProfileDraft(draft)
      await models.setModelConnectionAPIKey(profile.connectionId, key)
      models.setModelRoleAssignment('design', profile.id)
    },
    { firstModelID, key, name: CHATGPT_DESIGN_MODEL }
  )
}
