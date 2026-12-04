import { createContractClient } from '#cloud/client/contract'
import type { CloudFetch } from '#cloud/client/discovery'
import {
  serviceErrorSchema,
  servicesContract,
  CLOUD_SERVICES_API_PATHS,
  sendsTokenSafely,
  IMAGE_MEDIA_TYPES,
  type ImageMediaType,
  type ImageRequestInput,
  type ServiceCatalog,
  type ServiceErrorCode,
  type CreditWallet,
  type SearchRequestInput,
  type SearchResponse
} from '#cloud/contract'
import { joinURL, withoutTrailingSlash } from 'ufo'
import * as v from 'valibot'
import { MIMEType } from 'whatwg-mimetype'

/** Where a request gets the token it sends, and how it drops one the service refused. */
export type CloudServicesTokenSource = {
  token(): Promise<string>
  /** Forgets `token`, so the next call signs a new one. */
  invalidate(token: string): void
}

export class CloudServiceError extends Error {
  override readonly name = 'CloudServiceError'

  constructor(
    readonly status: number,
    readonly code?: ServiceErrorCode
  ) {
    super(`OpenPencil services request failed with HTTP ${status}`)
  }
}

/** A service endpoint a token would reach in the clear, which no request is sent to. */
export class CloudServiceInsecureEndpointError extends Error {
  override readonly name = 'CloudServiceInsecureEndpointError'

  constructor(readonly url: string) {
    super('OpenPencil services and billing are reached only over HTTPS')
  }
}

/** Whether a request can be sent twice: a stream, in `init` or a `Request`, is read by the first. */
function replayable(input: RequestInfo | URL, body: RequestInit['body']): boolean {
  if (input instanceof Request && input.body) return false
  return !(body instanceof ReadableStream)
}

/**
 * Sends each request with a current token. A token the service refuses, for instance one signed
 * by a key Cloud has since replaced, is dropped and a request that can be replayed is sent once
 * more with a new one.
 */
export function cloudServicesFetch(
  tokens: CloudServicesTokenSource,
  fetch: CloudFetch
): CloudFetch {
  const send = async (input: RequestInfo | URL, init: RequestInit | undefined, token: string) => {
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return fetch(input, { ...init, headers })
  }
  return async (input, init) => {
    const url = input instanceof Request ? input.url : input
    // Refused before a token is even signed, so none is sent where the network could read it.
    if (!sendsTokenSafely(url)) throw new CloudServiceInsecureEndpointError(String(url))
    const token = await tokens.token()
    const response = await send(input, init, token)
    if (response.status !== 401) return response
    tokens.invalidate(token)
    if (!replayable(input, init?.body)) return response
    return send(input, init, await tokens.token())
  }
}

function refused(status: number, body: unknown): CloudServiceError {
  const error = v.safeParse(serviceErrorSchema, body)
  return new CloudServiceError(status, error.success ? error.output.error.code : undefined)
}

const jsonBodySchema = v.pipe(v.string(), v.parseJson(), v.unknown())
const imageMediaTypeSchema = v.picklist(IMAGE_MEDIA_TYPES)

/** An image a service generated, as the bytes of its file. */
export type GeneratedImage = { bytes: Uint8Array; mediaType: ImageMediaType }

/** A service answered an image request with something other than an image. */
export class CloudServiceImageError extends Error {
  override readonly name = 'CloudServiceImageError'

  constructor(readonly contentType: string | null) {
    super(`OpenPencil services answered an image request with ${contentType ?? 'no content type'}`)
  }
}

export type CloudServicesClientOptions = {
  /** The service's endpoint, as Cloud's discovery names it. */
  endpoint: string
  tokens: CloudServicesTokenSource
  fetch: CloudFetch
}

/**
 * The services a Cloud advertises: the model API base URL, catalog, wallet, search, and image
 * generation.
 */
export function createCloudServicesClient(options: CloudServicesClientOptions) {
  const endpoint = withoutTrailingSlash(options.endpoint)
  const fetch = cloudServicesFetch(options.tokens, options.fetch)
  // Answers are checked against the contract rather than trusted: the service is deployed apart
  // from this client, and takes no cookies, only the token.
  const service = createContractClient(servicesContract, endpoint, {
    fetch,
    headers: {},
    credentials: 'omit',
    refusal: refused
  })
  return {
    /** The base URL an OpenAI-compatible client sends chat completions below. */
    modelBaseURL: joinURL(endpoint, CLOUD_SERVICES_API_PATHS.base),
    fetch,
    catalog(): Promise<ServiceCatalog> {
      return service.catalog()
    },
    wallet(): Promise<CreditWallet> {
      return service.wallet()
    },
    /** A web search, charged to the workspace; only when the catalog lists `search`. */
    search(input: SearchRequestInput): Promise<SearchResponse> {
      return service.search({ body: input })
    },
    /**
     * One image, charged to the workspace; only with a model the catalog's `images` lists. The
     * answer is the image's bytes rather than JSON, so it is read here instead of by the contract
     * client.
     */
    async generateImage(input: ImageRequestInput): Promise<GeneratedImage> {
      const response = await fetch(joinURL(endpoint, CLOUD_SERVICES_API_PATHS.images), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        credentials: 'omit'
      })
      if (!response.ok) {
        const body = v.safeParse(jsonBodySchema, await response.text())
        throw refused(response.status, body.success ? body.output : null)
      }
      // The essence is the type and subtype in lowercase, without parameters such as `charset`.
      const contentType = response.headers.get('Content-Type')
      const essence = contentType === null ? null : MIMEType.parse(contentType)?.essence
      const mediaType = v.safeParse(imageMediaTypeSchema, essence)
      if (!mediaType.success) throw new CloudServiceImageError(contentType)
      return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType: mediaType.output }
    }
  }
}

export type CloudServicesClient = ReturnType<typeof createCloudServicesClient>
