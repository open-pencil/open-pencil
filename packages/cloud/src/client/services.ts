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
  VECTOR_MEDIA_TYPE,
  type VectorRequestInput,
  type ServiceCatalog,
  type ServiceErrorCode,
  type CreditWallet,
  type SearchRequestInput,
  type SearchResponse,
  type InspirationRequestInput,
  type InspirationResponse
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
const vectorMediaTypeSchema = v.literal(VECTOR_MEDIA_TYPE)

/** An image a service generated, as the bytes of its file. */
export type GeneratedImage = { bytes: Uint8Array; mediaType: ImageMediaType }

/** A service answered a request for a file, an image or a vector, with something else. */
export class CloudServiceFileError extends Error {
  override readonly name = 'CloudServiceFileError'

  constructor(readonly contentType: string | null) {
    super(`OpenPencil services answered a file request with ${contentType ?? 'no content type'}`)
  }
}

export type CloudServicesClientOptions = {
  /** The service's endpoint, as Cloud's discovery names it. */
  endpoint: string
  tokens: CloudServicesTokenSource
  fetch: CloudFetch
}

/**
 * The services a Cloud advertises: the model API base URL, catalog, wallet, search, and image and
 * vector generation.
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

  /** Posts `input` for a file, whose type `mediaTypes` must name, and refuses any other answer. */
  async function requestFile<MediaType extends string>(
    path: string,
    input: unknown,
    mediaTypes: v.GenericSchema<unknown, MediaType>
  ): Promise<{ response: Response; mediaType: MediaType }> {
    const response = await fetch(joinURL(endpoint, path), {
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
    const mediaType = v.safeParse(mediaTypes, essence)
    if (!mediaType.success) throw new CloudServiceFileError(contentType)
    return { response, mediaType: mediaType.output }
  }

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
    /** Pages from a curated gallery, charged to the workspace; only when the catalog lists `inspiration`. */
    searchInspiration(input: InspirationRequestInput): Promise<InspirationResponse> {
      return service.inspiration({ body: input })
    },
    /**
     * One image, charged to the workspace; only with a model the catalog's `images` lists. The
     * answer is the image's bytes rather than JSON, so it is read here instead of by the contract
     * client.
     */
    async generateImage(input: ImageRequestInput): Promise<GeneratedImage> {
      const { response, mediaType } = await requestFile(
        CLOUD_SERVICES_API_PATHS.images,
        input,
        imageMediaTypeSchema
      )
      return { bytes: new Uint8Array(await response.arrayBuffer()), mediaType }
    },
    /**
     * One vector drawing as an SVG document, charged to the workspace; only with a model the
     * catalog's `vectors` lists. It comes from a model, so import it rather than render it as
     * markup.
     */
    async generateVector(input: VectorRequestInput): Promise<string> {
      const { response } = await requestFile(
        CLOUD_SERVICES_API_PATHS.vectors,
        input,
        vectorMediaTypeSchema
      )
      return response.text()
    }
  }
}

export type CloudServicesClient = ReturnType<typeof createCloudServicesClient>
