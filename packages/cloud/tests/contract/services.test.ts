import { describe, expect, test } from 'bun:test'

import {
  servicesTokenClaimsSchema,
  CLOUD_SERVICES_TOKEN_AUDIENCE,
  CLOUD_PROTOCOL_VERSION,
  parseCloudDiscovery,
  parseCreateServicesToken,
  parseImageRequest,
  parseSearchRequest,
  parseInspirationRequest,
  inspirationResultSchema,
  imageHold,
  parseVectorRequest,
  vectorHold,
  searchResultSchema,
  serviceCatalogSchema,
  workspaceEntitlementsSchema,
  MAX_SEARCH_RESULTS,
  MAX_INSPIRATION_RESULTS,
  type ImageModel,
  type VectorModel
} from '#cloud/contract'
import * as v from 'valibot'

const discovery = {
  protocolVersion: CLOUD_PROTOCOL_VERSION,
  deployment: 'official' as const,
  apiURL: 'https://cloud.example.com/api',
  authURL: 'https://cloud.example.com/api/auth',
  authentication: { socialProviders: [], enterpriseSSO: false },
  capabilities: { documents: true, workspaces: true, collaboration: true, embedding: false }
}

describe('Cloud services contract', () => {
  test('discovery stays valid without services, so older servers still parse', () => {
    expect(parseCloudDiscovery(discovery).services).toBeUndefined()
  })

  test('discovery advertises services only for a contract version editors speak', () => {
    const services = { endpoint: 'https://services.example.com', contractVersion: '1' as const }
    expect(parseCloudDiscovery({ ...discovery, services }).services).toEqual(services)
    expect(() =>
      parseCloudDiscovery({ ...discovery, services: { ...services, contractVersion: '2' } })
    ).toThrow()
  })

  test('token requests name a workspace by its ID', () => {
    const workspaceId = crypto.randomUUID()
    expect(parseCreateServicesToken({ workspaceId })).toEqual({ workspaceId })
    expect(() => parseCreateServicesToken({ workspaceId: 'personal' })).toThrow()
  })

  test('token claims carry the workspace, the account it spends, and its allowance', () => {
    const claims = {
      iss: 'https://cloud.example.com',
      aud: CLOUD_SERVICES_TOKEN_AUDIENCE,
      sub: 'user-1',
      workspaceId: crypto.randomUUID(),
      accountId: 'owner-1',
      monthlyCreditAllowance: null,
      iat: 1,
      exp: 2
    }
    expect(v.parse(servicesTokenClaimsSchema, claims)).toEqual(claims)
    expect(v.is(servicesTokenClaimsSchema, { ...claims, aud: 'other' })).toBe(false)
  })

  test('a catalog lists search only when the service offers it', () => {
    const catalog = { models: [], defaultModelID: 'model' }
    expect(v.parse(serviceCatalogSchema, catalog).search).toBeUndefined()
    expect(
      v.parse(serviceCatalogSchema, { ...catalog, search: { creditsPerRequest: 7 } }).search
    ).toEqual({ creditsPerRequest: 7 })
  })

  test('a catalog lists image models only when the service generates images', () => {
    const catalog = { models: [], defaultModelID: 'model' }
    const model: ImageModel = {
      id: 'image',
      label: 'Image',
      aspectRatios: ['1:1', '16:9'],
      pricing: {
        kind: 'fixed',
        prices: [{ resolution: '1K', quality: 'auto', creditsPerRequest: 60 }]
      }
    }
    expect(v.parse(serviceCatalogSchema, catalog).images).toBeUndefined()
    const images = { models: [model], defaultModelID: 'image' }
    expect(v.parse(serviceCatalogSchema, { ...catalog, images }).images).toEqual(images)
    expect(
      v.is(serviceCatalogSchema, { ...catalog, images: { ...images, defaultModelID: 'other' } })
    ).toBe(false)
    const price = { resolution: '1K', quality: 'auto', creditsPerRequest: 60 } as const
    const twice = { ...model, pricing: { kind: 'fixed', prices: [price, price] } }
    expect(v.is(serviceCatalogSchema, { ...catalog, images: { ...images, models: [twice] } })).toBe(
      false
    )
  })

  test('an image request holds only what its model offers, priced or measured', () => {
    const model: ImageModel = {
      id: 'image',
      label: 'Image',
      aspectRatios: ['1:1', '16:9'],
      pricing: {
        kind: 'fixed',
        prices: [
          { resolution: '1K', quality: 'auto', creditsPerRequest: 60 },
          { resolution: '2K', quality: 'high', creditsPerRequest: 180 }
        ]
      }
    }
    const request = parseImageRequest({ model: 'image', prompt: '  a paper crane ' })
    expect(request).toEqual({
      model: 'image',
      prompt: 'a paper crane',
      resolution: '1K',
      quality: 'auto',
      aspectRatio: '1:1'
    })
    expect(imageHold(model, request)).toBe(60)
    expect(imageHold(model, { ...request, resolution: '2K', quality: 'high' })).toBe(180)
    expect(imageHold(model, { ...request, quality: 'high' })).toBeNull()
    expect(imageHold(model, { ...request, aspectRatio: '4:3' })).toBeNull()
    const metered: ImageModel = {
      ...model,
      pricing: {
        kind: 'tokens',
        creditsPerMillionInputTokens: 7143,
        creditsPerMillionOutputTokens: 42858,
        holds: [{ resolution: '1K', quality: 'high', creditsHeld: 300 }]
      }
    }
    expect(imageHold(metered, { ...request, quality: 'high' })).toBe(300)
    expect(imageHold(metered, request)).toBeNull()
    expect(() => parseImageRequest({ model: 'image', prompt: '   ' })).toThrow()
    expect(() => parseImageRequest({ model: 'image', prompt: 'a', resolution: '8K' })).toThrow()
  })

  test('a catalog lists vector models, each priced per vector or by measured tokens', () => {
    const catalog = { models: [], defaultModelID: 'model' }
    const fixed: VectorModel = {
      id: 'recraft',
      label: 'Recraft',
      aspectRatios: ['1:1'],
      pricing: { kind: 'fixed', creditsPerRequest: 115 }
    }
    const tokens: VectorModel = {
      id: 'arrow',
      label: 'Arrow',
      aspectRatios: ['1:1', '16:9'],
      pricing: {
        kind: 'tokens',
        creditsPerMillionInputTokens: 5715,
        creditsPerMillionOutputTokens: 28572,
        creditsHeld: 430
      }
    }
    expect(v.parse(serviceCatalogSchema, catalog).vectors).toBeUndefined()
    const vectors = { models: [fixed, tokens], defaultModelID: 'arrow' }
    expect(v.parse(serviceCatalogSchema, { ...catalog, vectors }).vectors).toEqual(vectors)
    expect(
      v.is(serviceCatalogSchema, { ...catalog, vectors: { ...vectors, defaultModelID: 'other' } })
    ).toBe(false)
    // Valid but for its pricing, which names no token rates.
    const unpriced = { ...fixed, pricing: { kind: 'tokens', creditsHeld: 1 } }
    const priced = { ...unpriced, pricing: tokens.pricing }
    const only = (model: unknown) => ({ models: [model], defaultModelID: fixed.id })
    expect(v.is(serviceCatalogSchema, { ...catalog, vectors: only(priced) })).toBe(true)
    expect(v.is(serviceCatalogSchema, { ...catalog, vectors: only(unpriced) })).toBe(false)
  })

  test('a vector request holds its fixed price, or what a token-priced model holds', () => {
    const request = parseVectorRequest({ model: 'arrow', prompt: '  a paper crane ' })
    expect(request).toEqual({ model: 'arrow', prompt: 'a paper crane', aspectRatio: '1:1' })
    const pricing = { kind: 'fixed', creditsPerRequest: 115 } as const
    const model: VectorModel = { id: 'recraft', label: 'Recraft', aspectRatios: ['1:1'], pricing }
    expect(vectorHold(model, request)).toBe(115)
    expect(vectorHold(model, { aspectRatio: '16:9' })).toBeNull()
    const metered: VectorModel = {
      ...model,
      pricing: {
        kind: 'tokens',
        creditsPerMillionInputTokens: 1,
        creditsPerMillionOutputTokens: 1,
        creditsHeld: 430
      }
    }
    expect(vectorHold(metered, request)).toBe(430)
    expect(() => parseVectorRequest({ model: 'arrow', prompt: ' ' })).toThrow()
  })

  test('a catalog recommends only models it lists', () => {
    const model = {
      id: 'model',
      label: 'Model',
      creditsPerMillionInputTokens: 1,
      creditsPerMillionOutputTokens: 1,
      contextTokens: 1,
      capabilities: { reasoning: false, vision: false, tools: true }
    }
    const catalog = {
      models: [model],
      defaultModelID: 'model',
      roleModels: { design: 'model', review: 'model', fast: 'model', vision: null }
    }
    expect(v.is(serviceCatalogSchema, catalog)).toBe(true)
    expect(
      v.is(serviceCatalogSchema, {
        ...catalog,
        roleModels: { ...catalog.roleModels, review: 'missing' }
      })
    ).toBe(false)
    // Fast tasks call tools, so a model without them can't be recommended for Fast.
    const textOnly = { ...model, id: 'text', capabilities: { ...model.capabilities, tools: false } }
    expect(
      v.is(serviceCatalogSchema, {
        ...catalog,
        models: [model, textOnly],
        roleModels: { ...catalog.roleModels, fast: 'text' }
      })
    ).toBe(false)
  })

  test('a search asks for a trimmed query and at most ten results, five by default', () => {
    expect(parseSearchRequest({ query: '  design systems ' })).toEqual({
      query: 'design systems',
      numResults: 5
    })
    expect(parseSearchRequest({ query: 'grids', numResults: MAX_SEARCH_RESULTS }).numResults).toBe(
      MAX_SEARCH_RESULTS
    )
    expect(() => parseSearchRequest({ query: '   ' })).toThrow()
    expect(() => parseSearchRequest({ query: 'grids', numResults: 11 })).toThrow()
  })

  test('a search result links only to a web page, which editors open when clicked', () => {
    const result = { title: 'Grids', publishedAt: null, author: null, text: '' }
    expect(v.is(searchResultSchema, { ...result, url: 'https://example.com/grids' })).toBe(true)
    const script = ['javascript', 'alert(1)'].join(':')
    expect(v.is(searchResultSchema, { ...result, url: script })).toBe(false)
    expect(v.is(searchResultSchema, { ...result, url: 'data:text/html,hi' })).toBe(false)
  })
})

describe('Cloud services inspiration contract', () => {
  const page = {
    url: 'https://studio.example.com',
    title: 'Studio',
    thumbnailURL: 'https://services.example.com/v1/inspiration/thumbnails/studio.jpg',
    headline: 'We make quiet software',
    tags: [
      { kind: 'style', label: 'Minimal' },
      { kind: 'section', label: 'Pricing' }
    ],
    source: { name: 'One Page Love', url: 'https://onepagelove.com/studio' },
    authors: ['Ada Studio']
  }

  test('an inspiration search asks for a trimmed query and at most six pages, four by default', () => {
    expect(parseInspirationRequest({ query: '  saas, dark minimal ' })).toEqual({
      query: 'saas, dark minimal',
      numResults: 4
    })
    expect(
      parseInspirationRequest({ query: 'portfolio', numResults: MAX_INSPIRATION_RESULTS })
        .numResults
    ).toBe(MAX_INSPIRATION_RESULTS)
    expect(() => parseInspirationRequest({ query: '  ' })).toThrow()
    expect(() =>
      parseInspirationRequest({ query: 'portfolio', numResults: MAX_INSPIRATION_RESULTS + 1 })
    ).toThrow()
  })

  test('a catalog offers inspiration at a price per search, and parses without it', () => {
    const catalog = { models: [], defaultModelID: 'model' }
    expect(v.parse(serviceCatalogSchema, catalog).inspiration).toBeUndefined()
    expect(
      v.parse(serviceCatalogSchema, { ...catalog, inspiration: { creditsPerRequest: 3 } })
        .inspiration
    ).toEqual({ creditsPerRequest: 3 })
  })

  test('a page names the gallery it came from, and links only to web pages', () => {
    expect(v.is(inspirationResultSchema, page)).toBe(true)
    const script = ['javascript', 'alert(1)'].join(':')
    expect(v.is(inspirationResultSchema, { ...page, url: script })).toBe(false)
    expect(v.is(inspirationResultSchema, { ...page, thumbnailURL: 'data:image/png,x' })).toBe(false)
    expect(
      v.is(inspirationResultSchema, { ...page, source: { ...page.source, url: script } })
    ).toBe(false)
    expect(v.is(inspirationResultSchema, { ...page, source: { ...page.source, name: '' } })).toBe(
      false
    )
    expect(
      v.is(inspirationResultSchema, { ...page, tags: [{ kind: 'mood', label: 'Calm' }] })
    ).toBe(false)
  })
})

describe('workspace entitlements contract', () => {
  test('reads entitlements from servers released before services', () => {
    const entitlements = v.parse(workspaceEntitlementsSchema, {
      features: {
        links: true,
        guestView: true,
        guestEdit: false,
        guestPresence: true,
        collaboration: true,
        revisionHistory: true
      },
      limits: { maximumFileBytes: 1, maximumStorageBytes: null, maximumParticipants: null },
      usage: { committedStorageBytes: 0, reservedStorageBytes: 0 }
    })
    expect(entitlements.features.cloudServices).toBe(false)
    expect(entitlements.limits.monthlyCreditAllowance).toBeNull()
  })
})
