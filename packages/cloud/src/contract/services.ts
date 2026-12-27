import * as v from 'valibot'

/**
 * The contract between editors, Cloud, and the services Cloud advertises: AI models, web search,
 * image and vector generation, and other paid capabilities as they arrive. Cloud only advertises
 * the service and signs short-lived tokens for it; the service, official or self-hosted, calls the
 * providers and keeps the credit wallet. It is versioned apart from the Cloud protocol so a
 * service can change without a Cloud release.
 */
export const CLOUD_SERVICES_CONTRACT_VERSION = '1' as const
/** The `aud` of every token Cloud signs for its services. */
export const CLOUD_SERVICES_TOKEN_AUDIENCE = 'openpencil-services' as const
/** Where Cloud publishes the public keys a service verifies its tokens with. */
export const CLOUD_SERVICES_JWKS_PATH = '/.well-known/jwks.json' as const

/**
 * Where a service answers, below the discovered `endpoint`. Model requests follow the OpenAI chat
 * completions API, so an OpenAI-compatible client takes `${endpoint}${base}` as its base URL.
 */
export const CLOUD_SERVICES_API_PATHS = {
  base: '/v1',
  chatCompletions: '/v1/chat/completions',
  catalog: '/v1/catalog',
  wallet: '/v1/wallet',
  usage: '/v1/usage',
  search: '/v1/search',
  inspiration: '/v1/inspiration',
  images: '/v1/images',
  vectors: '/v1/vectors'
} as const

const urlSchema = v.pipe(v.string(), v.url())
/** A link editors open when clicked or load as an image, so a `javascript:` URL must never pass. */
const webURLSchema = v.pipe(urlSchema, v.regex(/^https?:\/\//i, 'A link must be an HTTP(S) URL'))
const creditsSchema = v.pipe(v.number(), v.integer(), v.minValue(0))

export const cloudServicesDiscoverySchema = v.object({
  endpoint: urlSchema,
  contractVersion: v.literal(CLOUD_SERVICES_CONTRACT_VERSION)
})
export type CloudServicesDiscovery = v.InferOutput<typeof cloudServicesDiscoverySchema>

export const createServicesTokenSchema = v.object({ workspaceId: v.pipe(v.string(), v.uuid()) })
export type CreateServicesTokenInput = v.InferOutput<typeof createServicesTokenSchema>

export function parseCreateServicesToken(input: unknown): CreateServicesTokenInput {
  return v.parse(createServicesTokenSchema, input)
}

export const servicesTokenSchema = v.object({
  token: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.pipe(v.string(), v.isoTimestamp())
})
export type ServicesToken = v.InferOutput<typeof servicesTokenSchema>

/** What a service may rely on once a token's signature, issuer, audience, and expiry check. */
export const servicesTokenClaimsSchema = v.object({
  iss: urlSchema,
  aud: v.literal(CLOUD_SERVICES_TOKEN_AUDIENCE),
  sub: v.pipe(v.string(), v.minLength(1)),
  workspaceId: v.pipe(v.string(), v.uuid()),
  /**
   * The account whose credits the request spends: the workspace's owner, whose allowance every
   * workspace they own shares.
   */
  accountId: v.pipe(v.string(), v.minLength(1)),
  /** Credits the owner's plan grants each month; `null` when Cloud sets no allowance. */
  monthlyCreditAllowance: v.nullable(creditsSchema),
  iat: v.pipe(v.number(), v.integer()),
  exp: v.pipe(v.number(), v.integer())
})
export type ServicesTokenClaims = v.InferOutput<typeof servicesTokenClaimsSchema>

/**
 * What a model charges per million input and output tokens, named alike wherever a price is
 * measured in tokens.
 */
const tokenRatesEntries = {
  creditsPerMillionInputTokens: creditsSchema,
  creditsPerMillionOutputTokens: creditsSchema
}

export const chatModelSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  label: v.pipe(v.string(), v.minLength(1)),
  ...tokenRatesEntries,
  contextTokens: v.pipe(v.number(), v.integer(), v.minValue(1)),
  capabilities: v.object({ reasoning: v.boolean(), vision: v.boolean(), tools: v.boolean() })
})
export type ChatModel = v.InferOutput<typeof chatModelSchema>

/**
 * What one web search costs; a service without search leaves it out of its catalog. Every fixed
 * price, a search's, an image's, or a vector's, is `creditsPerRequest`.
 */
export const searchPricingSchema = v.object({ creditsPerRequest: creditsSchema })
export type SearchPricing = v.InferOutput<typeof searchPricingSchema>

const modelIDSchema = v.pipe(v.string(), v.minLength(1))

/**
 * The model the service recommends for each of the editor's roles: Design runs the chat, Review
 * critiques designs, Fast does quick tasks such as naming conversations, and Vision reads images.
 * An editor signed in to the service with no model of its own yet sets itself up with them, so
 * nobody has to choose one. Vision `null` recommends none, and the editor leaves it unassigned.
 */
export const roleModelsSchema = v.object({
  design: modelIDSchema,
  review: modelIDSchema,
  fast: modelIDSchema,
  vision: v.nullable(modelIDSchema)
})
export type RoleModels = v.InferOutput<typeof roleModelsSchema>

/** The aspect ratios a generated image or vector may have. */
export const ASPECT_RATIOS = [
  '1:1',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '4:5',
  '5:4',
  '16:9',
  '9:16',
  '21:9',
  '9:21'
] as const
export type AspectRatio = (typeof ASPECT_RATIOS)[number]
/** The longest prompt an image or vector request takes, in characters. */
export const MAX_PROMPT_LENGTH = 4_000

const promptSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_PROMPT_LENGTH))
const aspectRatiosSchema = v.pipe(v.array(v.picklist(ASPECT_RATIOS)), v.minLength(1))

/**
 * A price measured in tokens: a service holds `creditsHeld` while the request runs, then charges
 * the tokens the provider measured at the model's rates, which may be more or less than it held,
 * since a model's own output limit may not bound what it spends.
 */
const tokenPricingEntries = {
  kind: v.literal('tokens'),
  ...tokenRatesEntries
}

/** Output resolution tiers; a provider derives the pixel size from the tier and aspect ratio. */
export const IMAGE_RESOLUTIONS = ['512', '1K', '2K', '4K'] as const
export type ImageResolution = (typeof IMAGE_RESOLUTIONS)[number]
/** `auto` is the provider's own choice, and the only one a model without a quality setting has. */
export const IMAGE_QUALITIES = ['auto', 'low', 'medium', 'high'] as const
export type ImageQuality = (typeof IMAGE_QUALITIES)[number]
/** What a generated image's bytes may be, named by the answer's `Content-Type`. */
export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number]

const imageOptionEntries = {
  resolution: v.picklist(IMAGE_RESOLUTIONS),
  quality: v.picklist(IMAGE_QUALITIES)
}

/** Each resolution and quality an image model offers, listed once. */
function eachOptionOnce(options: { resolution: string; quality: string }[]): boolean {
  return (
    new Set(options.map((option) => `${option.resolution} ${option.quality}`)).size ===
    options.length
  )
}

/**
 * How an image model is charged, for each resolution and quality it offers. `fixed` lists what
 * one image costs, which a service holds before generating and charges exactly, as it does a
 * search. `tokens` lists what a service holds for each, and charges the measured tokens.
 */
export const imagePricingSchema = v.variant('kind', [
  v.object({
    kind: v.literal('fixed'),
    prices: v.pipe(
      v.array(v.object({ ...imageOptionEntries, creditsPerRequest: creditsSchema })),
      v.minLength(1),
      v.check(
        (prices) => eachOptionOnce(prices),
        'An image model prices each resolution and quality once'
      )
    )
  }),
  v.object({
    ...tokenPricingEntries,
    holds: v.pipe(
      v.array(v.object({ ...imageOptionEntries, creditsHeld: creditsSchema })),
      v.minLength(1),
      v.check(
        (holds) => eachOptionOnce(holds),
        'An image model holds for each resolution and quality once'
      )
    )
  })
])
export type ImagePricing = v.InferOutput<typeof imagePricingSchema>

/** An image model; a request may ask only for a resolution and quality its pricing lists. */
export const imageModelSchema = v.object({
  id: modelIDSchema,
  label: v.pipe(v.string(), v.minLength(1)),
  aspectRatios: aspectRatiosSchema,
  pricing: imagePricingSchema
})
export type ImageModel = v.InferOutput<typeof imageModelSchema>

/** The image models a service offers; a service without image generation leaves it out. */
export const imageCatalogSchema = v.pipe(
  v.object({
    models: v.pipe(v.array(imageModelSchema), v.minLength(1)),
    defaultModelID: modelIDSchema
  }),
  v.check(
    ({ models, defaultModelID }) => models.some((model) => model.id === defaultModelID),
    'The default image model is not in the catalog'
  )
)
export type ImageCatalog = v.InferOutput<typeof imageCatalogSchema>

/**
 * One image, generated from a prompt. The service answers with the image's bytes, typed by
 * `Content-Type` as one of `IMAGE_MEDIA_TYPES`, and with a service error's JSON otherwise.
 */
export const imageRequestSchema = v.object({
  model: modelIDSchema,
  prompt: promptSchema,
  resolution: v.optional(v.picklist(IMAGE_RESOLUTIONS), '1K'),
  quality: v.optional(v.picklist(IMAGE_QUALITIES), 'auto'),
  aspectRatio: v.optional(v.picklist(ASPECT_RATIOS), '1:1')
})
export type ImageRequestInput = v.InferInput<typeof imageRequestSchema>
export type ImageRequest = v.InferOutput<typeof imageRequestSchema>

export function parseImageRequest(input: unknown): ImageRequest {
  return v.parse(imageRequestSchema, input)
}

/**
 * What a service holds for `request` on `model` before generating, or `null` when the model does
 * not offer its resolution, quality, or aspect ratio, which a service refuses as
 * `invalid_request`. A `fixed` model is charged exactly this; a `tokens` model what it measures.
 */
export function imageHold(
  model: ImageModel,
  request: Pick<ImageRequest, 'resolution' | 'quality' | 'aspectRatio'>
): number | null {
  if (!model.aspectRatios.includes(request.aspectRatio)) return null
  const offers = (option: { resolution: string; quality: string }) =>
    option.resolution === request.resolution && option.quality === request.quality
  const { pricing } = model
  return pricing.kind === 'fixed'
    ? (pricing.prices.find(offers)?.creditsPerRequest ?? null)
    : (pricing.holds.find(offers)?.creditsHeld ?? null)
}

/** What a generated vector is, named by the answer's `Content-Type`. */
export const VECTOR_MEDIA_TYPE = 'image/svg+xml' as const

/**
 * How a vector model is charged. `fixed` costs the same for every vector, which a service holds
 * and charges exactly, as it does an image. `tokens` holds `creditsHeld` and charges the measured
 * tokens.
 */
export const vectorPricingSchema = v.variant('kind', [
  v.object({ kind: v.literal('fixed'), creditsPerRequest: creditsSchema }),
  v.object({ ...tokenPricingEntries, creditsHeld: creditsSchema })
])
export type VectorPricing = v.InferOutput<typeof vectorPricingSchema>

/** A model that draws SVG from a prompt, in the aspect ratios it lists. */
export const vectorModelSchema = v.object({
  id: modelIDSchema,
  label: v.pipe(v.string(), v.minLength(1)),
  aspectRatios: aspectRatiosSchema,
  pricing: vectorPricingSchema
})
export type VectorModel = v.InferOutput<typeof vectorModelSchema>

/** The vector models a service offers; a service without vector generation leaves it out. */
export const vectorCatalogSchema = v.pipe(
  v.object({
    models: v.pipe(v.array(vectorModelSchema), v.minLength(1)),
    defaultModelID: modelIDSchema
  }),
  v.check(
    ({ models, defaultModelID }) => models.some((model) => model.id === defaultModelID),
    'The default vector model is not in the catalog'
  )
)
export type VectorCatalog = v.InferOutput<typeof vectorCatalogSchema>

/**
 * One vector drawing, generated from a prompt. The service answers with the SVG document as
 * `VECTOR_MEDIA_TYPE`, and with a service error's JSON otherwise. The SVG comes from a model, so
 * editors import it as layers rather than put it in a page as markup.
 */
export const vectorRequestSchema = v.object({
  model: modelIDSchema,
  prompt: promptSchema,
  aspectRatio: v.optional(v.picklist(ASPECT_RATIOS), '1:1')
})
export type VectorRequestInput = v.InferInput<typeof vectorRequestSchema>
export type VectorRequest = v.InferOutput<typeof vectorRequestSchema>

export function parseVectorRequest(input: unknown): VectorRequest {
  return v.parse(vectorRequestSchema, input)
}

/**
 * What a service holds for `request` on `model` before generating, or `null` when the model does
 * not offer its aspect ratio, which a service refuses as `invalid_request`. A `fixed` model is
 * charged exactly this; a `tokens` model what it measures.
 */
export function vectorHold(
  model: VectorModel,
  request: Pick<VectorRequest, 'aspectRatio'>
): number | null {
  if (!model.aspectRatios.includes(request.aspectRatio)) return null
  return model.pricing.kind === 'fixed'
    ? model.pricing.creditsPerRequest
    : model.pricing.creditsHeld
}

export const serviceCatalogSchema = v.pipe(
  v.object({
    models: v.array(chatModelSchema),
    defaultModelID: modelIDSchema,
    /**
     * Absent from a service that predates it, or whose default model can't run the chat. Editors
     * then use `defaultModelID` for every role, except Vision when that model reads no images,
     * and set nothing up when it calls no tools.
     */
    roleModels: v.optional(roleModelsSchema),
    search: v.optional(searchPricingSchema),
    /** An inspiration search is priced as a web search is: the same for every request. */
    inspiration: v.optional(searchPricingSchema),
    images: v.optional(imageCatalogSchema),
    vectors: v.optional(vectorCatalogSchema)
  }),
  // Every recommendation names a model the catalog lists and can do its role: Design and Fast
  // call tools, and Vision reads images. An editor then never sets up a role it can't run.
  v.check(({ models, roleModels }) => {
    if (!roleModels) return true
    const can = (id: string | null, capability: 'tools' | 'vision' | null) => {
      if (id === null) return true
      const model = models.find((candidate) => candidate.id === id)
      return model !== undefined && (capability === null || model.capabilities[capability])
    }
    return (
      can(roleModels.design, 'tools') &&
      can(roleModels.review, null) &&
      can(roleModels.fast, 'tools') &&
      can(roleModels.vision, 'vision')
    )
  }, 'A recommended model is not in the catalog or cannot do its role')
)
export type ServiceCatalog = v.InferOutput<typeof serviceCatalogSchema>

export const creditBucketSchema = v.object({
  kind: v.picklist(['allowance', 'purchased', 'grant']),
  remaining: creditsSchema,
  expiresAt: v.nullable(v.pipe(v.string(), v.isoTimestamp()))
})
export type CreditBucket = v.InferOutput<typeof creditBucketSchema>

/**
 * A service records a request's charge before the request's answer ends, so a wallet read after
 * an answer includes what it cost.
 */
export const creditWalletSchema = v.object({
  /** Credits left to spend; `null` when the service sets no limit. */
  balance: v.nullable(creditsSchema),
  /** Spent first to last. */
  buckets: v.array(creditBucketSchema)
})
export type CreditWallet = v.InferOutput<typeof creditWalletSchema>

export const usageEntrySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  createdAt: v.pipe(v.string(), v.isoTimestamp()),
  kind: v.picklist(['model', 'image', 'vector', 'search', 'inspiration']),
  modelID: v.nullable(v.string()),
  userId: v.pipe(v.string(), v.minLength(1)),
  credits: creditsSchema
})
export type UsageEntry = v.InferOutput<typeof usageEntrySchema>

/** The most results one search returns. */
export const MAX_SEARCH_RESULTS = 10
/** The longest query a search takes, in characters. */
export const MAX_SEARCH_QUERY_LENGTH = 1_000

export const searchRequestSchema = v.object({
  query: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_SEARCH_QUERY_LENGTH)),
  numResults: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_SEARCH_RESULTS)),
    5
  )
})
export type SearchRequestInput = v.InferInput<typeof searchRequestSchema>
export type SearchRequest = v.InferOutput<typeof searchRequestSchema>

export function parseSearchRequest(input: unknown): SearchRequest {
  return v.parse(searchRequestSchema, input)
}

/** One page a search found, with the part of its text that answers the query. */
export const searchResultSchema = v.object({
  url: webURLSchema,
  title: v.string(),
  publishedAt: v.nullable(v.pipe(v.string(), v.isoTimestamp())),
  author: v.nullable(v.string()),
  text: v.string()
})
export type SearchResult = v.InferOutput<typeof searchResultSchema>

export const searchResponseSchema = v.object({ results: v.array(searchResultSchema) })
export type SearchResponse = v.InferOutput<typeof searchResponseSchema>

/** The most pages one inspiration search returns. */
export const MAX_INSPIRATION_RESULTS = 6

/**
 * A search of a curated gallery of real, well-designed pages, for the look a design should take.
 * The query names the kind of page and the look in the gallery's own words, such as "saas landing
 * page, dark minimal".
 */
export const inspirationRequestSchema = v.object({
  query: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_SEARCH_QUERY_LENGTH)),
  numResults: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_INSPIRATION_RESULTS)),
    4
  )
})
export type InspirationRequestInput = v.InferInput<typeof inspirationRequestSchema>
export type InspirationRequest = v.InferOutput<typeof inspirationRequestSchema>

export function parseInspirationRequest(input: unknown): InspirationRequest {
  return v.parse(inspirationRequestSchema, input)
}

/** What a gallery files a page under. */
export const INSPIRATION_TAG_KINDS = ['style', 'color', 'typeface', 'genre', 'section'] as const
export type InspirationTagKind = (typeof INSPIRATION_TAG_KINDS)[number]

/**
 * One page a gallery lists: the live page, a picture of its first screen, and what the gallery
 * files it under. `source` is the gallery's own entry for it, and `authors` who made the page;
 * editors show both wherever they show the page, as galleries ask in their terms.
 */
export const inspirationResultSchema = v.object({
  url: webURLSchema,
  title: v.string(),
  /** A picture of the page's first screen, served by the service, which allows reading it cross-origin. */
  thumbnailURL: webURLSchema,
  /** The headline of the page's first screen, when the gallery recorded it. */
  headline: v.nullable(v.string()),
  tags: v.array(v.object({ kind: v.picklist(INSPIRATION_TAG_KINDS), label: v.string() })),
  source: v.object({ name: v.pipe(v.string(), v.minLength(1)), url: webURLSchema }),
  authors: v.array(v.string())
})
export type InspirationResult = v.InferOutput<typeof inspirationResultSchema>

export const inspirationResponseSchema = v.object({ results: v.array(inspirationResultSchema) })
export type InspirationResponse = v.InferOutput<typeof inspirationResponseSchema>

export const usageQuerySchema = v.object({
  cursor: v.optional(v.pipe(v.string(), v.minLength(1)))
})
export type UsageQuery = v.InferOutput<typeof usageQuerySchema>

export function parseUsageQuery(input: unknown): UsageQuery {
  return v.parse(usageQuerySchema, input)
}

export const usagePageSchema = v.object({
  entries: v.array(usageEntrySchema),
  next: v.nullable(v.string())
})
export type UsagePage = v.InferOutput<typeof usagePageSchema>

/** Errors a service answers with, beside the upstream provider's own. */
export const serviceErrorCodeSchema = v.picklist([
  'invalid_request',
  'unauthorized',
  'insufficient_credits',
  'model_not_allowed',
  'capability_unavailable',
  'rate_limited'
])
export type ServiceErrorCode = v.InferOutput<typeof serviceErrorCodeSchema>

export const serviceErrorSchema = v.object({
  error: v.object({
    code: serviceErrorCodeSchema,
    message: v.optional(v.string()),
    /** With `insufficient_credits`: when the workspace's allowance renews, if the service knows. */
    resetsAt: v.optional(v.pipe(v.string(), v.isoTimestamp()))
  })
})
export type ServiceError = v.InferOutput<typeof serviceErrorSchema>

export const SERVICE_ERROR_STATUS = {
  invalid_request: 400,
  unauthorized: 401,
  insufficient_credits: 402,
  model_not_allowed: 403,
  /** A capability, such as search, the service does not offer. */
  capability_unavailable: 404,
  rate_limited: 429
} as const satisfies Record<ServiceErrorCode, number>

/**
 * Whether a bearer token may travel to `url`: over HTTPS, or in the clear only to a loopback
 * address, for development. Only literal addresses count, since a name such as `localhost` is
 * whatever the resolver answers. Services and billing tokens act as the account until they expire.
 */
export function sendsTokenSafely(url: string | URL): boolean {
  const { protocol, hostname } = new URL(url)
  if (protocol === 'https:') return true
  if (protocol !== 'http:') return false
  return hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(hostname)
}
