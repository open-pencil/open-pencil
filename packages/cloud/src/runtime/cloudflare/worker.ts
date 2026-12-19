import { AGENT_PAIRING_RELAY_PATH, defaultRelayURL, RELAY_PATH } from '#cloud/contract'
import { createPostgresCloudDatabase } from '#cloud/runtime/postgres/database'
import { createS3ObjectStore } from '#cloud/runtime/s3/objects'
import { createCloudServer } from '#cloud/runtime/site/server'
import {
  cleanupPassOptions,
  cloudErrorHandler,
  cloudRequestId,
  createCleanupServices,
  createCloudApp,
  createCloudAuthenticationRuntime,
  createConfiguredCloudPolicy,
  createInvitationOutbox,
  createTransactionalEmailService,
  createWebhookDeliveries,
  reportCloudError,
  runCleanup,
  type CloudErrorReporter,
  type CloudErrorSource,
  type TransactionalEmailService
} from '#cloud/server'
import { Hono } from 'hono'

import { fetchClientMetadataOnCloudflare } from './client-metadata'
import { createCloudflareEmailTransport } from './email'
import {
  cloudflareCloudSetup,
  type CloudflareCloudEnvironment,
  type PreparedCloudflareCloud
} from './environment'
import { cloudflareRayId } from './logging'
import { inMaintenance, maintenanceResponse } from './maintenance'
import {
  createCloudflareRelayObject,
  pairingFor,
  pairingRoute,
  relayFor,
  relayRoute
} from './relay'
import { finishAfterResponse } from './response'
import { assetSiteFiles } from './site'
import { createCloudflareWebhookTransport } from './webhooks'
import { provideXMLParser } from './xml'

function emailTransport({ config }: PreparedCloudflareCloud, env: CloudflareCloudEnvironment) {
  if (config.emailTransport !== 'cloudflare') return undefined
  if (!env.EMAIL) throw new Error('[email] transport = "cloudflare" needs the EMAIL binding')
  return createCloudflareEmailTransport(env.EMAIL)
}

/** A reporter whose reports keep the Worker running until they are sent. */
function keptAlive(
  reporter: CloudErrorReporter | undefined,
  context: Pick<ExecutionContext, 'waitUntil'>
): CloudErrorReporter | undefined {
  if (!reporter) return undefined
  return (error, errorContext) => {
    const reported = reporter(error, errorContext)
    context.waitUntil(reported)
    return reported
  }
}

/**
 * How many webhooks a request sends once it is done: each may take a slow receiver's whole
 * deadline, and `waitUntil` gives the Worker only so long after the response.
 */
const AFTER_REQUEST_WEBHOOKS = 5

/**
 * What one request or cron run needs. Workers can't share connections between requests, so each
 * gets its own database client, closed once its background work settles.
 */
function cloudServices(
  prepared: PreparedCloudflareCloud,
  env: CloudflareCloudEnvironment,
  context: Pick<ExecutionContext, 'waitUntil'>
) {
  const { config } = prepared
  const reporter = keptAlive(prepared.reportError, context)
  const reportError = (message: string, error: unknown, source: CloudErrorSource) =>
    reportCloudError(reporter, message, error, { source })
  // Hyperdrive keeps no session settings and ends queries past its own limit.
  const database = createPostgresCloudDatabase({
    connectionString: config.databaseURL,
    statementTimeoutMs: null
  })
  const objects = createS3ObjectStore(config)
  const transport = emailTransport(prepared, env)
  const queued = createTransactionalEmailService(database, {
    encryptionSecret: config.authSecret,
    from: config.emailFrom ?? '',
    replyTo: config.emailReplyTo,
    transport
  })
  // Mail is sent once the request is done rather than by a polling worker, so sign-in links
  // don't wait for the next cron run.
  let enqueued = false
  const email: TransactionalEmailService = {
    ...queued,
    enqueue(input, transaction) {
      enqueued = true
      return queued.enqueue(input, transaction)
    }
  }
  const background: Promise<unknown>[] = []
  const runInBackground = (task: Promise<unknown>) => {
    background.push(
      task.catch((error: unknown) => reportError('Background work failed', error, 'background'))
    )
  }
  const deliver = () =>
    email.deliverPending({
      batchSize: config.emailBatchSize,
      leaseDurationMs: config.emailLeaseDurationMs,
      maximumAttempts: config.emailMaximumAttempts
    })
  // Webhooks a request queued go out once it is done, as its email does; the cron sends the rest.
  let webhooksQueued = false
  const webhooks = createWebhookDeliveries(database, config, {
    transport: createCloudflareWebhookTransport({
      allowPrivateAddresses: config.webhookAllowPrivateAddresses
    }),
    policy: createConfiguredCloudPolicy(config, database),
    email: transport ? email : undefined
  })
  const deliverWebhooks = (batchSize = config.webhookBatchSize) =>
    webhooks.deliverPending({ batchSize, leaseDurationMs: config.webhookLeaseDurationMs })
  return {
    config,
    database,
    objects,
    email,
    transport,
    runInBackground,
    deliver,
    deliverWebhooks,
    onWebhookQueued: () => {
      webhooksQueued = true
    },
    reporter,
    /** Sends what the request queued and closes the database after everything it started. */
    finish() {
      context.waitUntil(
        Promise.allSettled(background)
          // Email first, as sign-in links wait on it; then a few of the webhooks the request
          // queued, which `waitUntil` has time for, leaving the rest to the cron.
          .then(() => (enqueued && transport ? deliver() : undefined))
          .catch((error: unknown) => reportError('Sending email failed', error, 'email'))
          .then(() => (webhooksQueued ? deliverWebhooks(AFTER_REQUEST_WEBHOOKS) : undefined))
          .catch((error: unknown) => reportError('Sending webhooks failed', error, 'webhooks'))
          .then(() => database.destroy())
      )
    }
  }
}

/**
 * Cleanup, email that failed to send after its request or that a full batch left behind, and
 * webhooks due now, such as a document's changes after their window or a retry.
 */
async function runScheduled(
  prepared: PreparedCloudflareCloud,
  env: CloudflareCloudEnvironment,
  context: Pick<ExecutionContext, 'waitUntil'>
) {
  const services = cloudServices(prepared, env, context)
  const { config, database, objects } = services
  try {
    if (config.cleanupEnabled) {
      const policy = createConfiguredCloudPolicy(config, database)
      await runCleanup(
        createCleanupServices(
          config,
          database,
          objects,
          policy,
          services.reporter,
          services.transport ? services.email : undefined
        ),
        cleanupPassOptions(config)
      )
    }
    try {
      // Before the webhooks, whose receivers may be slow; a notice they queue goes out at the end.
      if (services.transport) await services.deliver()
    } finally {
      await services.deliverWebhooks().catch((error: unknown) =>
        reportCloudError(services.reporter, 'Sending webhooks failed', error, {
          source: 'webhooks'
        })
      )
    }
  } finally {
    services.finish()
  }
}

/**
 * OpenPencil Cloud on Cloudflare Workers, configured by a deployment TOML. The Worker serves the
 * API, the editor, and the portal per request, a Durable Object per document runs its collaboration rooms, and a
 * Cron Trigger runs cleanup and retries email.
 */
export type CloudflareCloudOptions = {
  /**
   * Where collaboration rooms' Durable Objects run and keep their storage, such as `eu` for a
   * deployment whose data stays in the EU; by default, near whoever opens the room first.
   */
  relayJurisdiction?: DurableObjectJurisdiction
}

export function createCloudflareCloud(
  configSource: string,
  { relayJurisdiction }: CloudflareCloudOptions = {}
) {
  provideXMLParser()
  const { prepare, reporter } = cloudflareCloudSetup(configSource)
  const relay = (env: CloudflareCloudEnvironment, documentId: string) =>
    relayFor(env, documentId, relayJurisdiction)

  const router = new Hono<{ Bindings: CloudflareCloudEnvironment }>()
    // Setup, relay routing, and the runtime around the app; the app reports its own errors.
    .onError((error, c) => cloudErrorHandler(keptAlive(reporter(), c.executionCtx))(error, c))
    .use('*', cloudRequestId(cloudflareRayId))
    .get(RELAY_PATH, relayRoute(relayJurisdiction))
    .get(
      AGENT_PAIRING_RELAY_PATH,
      pairingRoute(async (env) => (await prepare(env)).config.agentPairing, relayJurisdiction)
    )
    .all('*', async (c) => {
      const prepared = await prepare(c.env)
      const services = cloudServices(prepared, c.env, c.executionCtx)
      const { config, database, email, transport, runInBackground } = services
      let response: Response
      try {
        const { auth, enrollment } = createCloudAuthenticationRuntime(config, database, email, {
          runInBackground,
          validateSchema: false,
          fetchClientMetadata: fetchClientMetadataOnCloudflare
        })
        const app = createCloudApp({
          config,
          database,
          auth,
          objects: services.objects,
          invitationOutbox: transport ? createInvitationOutbox(email) : undefined,
          transactionalEmail: email,
          enrollment,
          servicesSigningKey: prepared.servicesSigningKey,
          relayURL: config.relayURL ?? defaultRelayURL(config.publicURL),
          onDocumentRestored: (documentId) =>
            runInBackground(relay(c.env, documentId).startOver(documentId)),
          onDocumentTakenDown: (documentId) =>
            runInBackground(relay(c.env, documentId).closeDocument(documentId)),
          onDocumentVersionsChanged: (documentId) =>
            runInBackground(relay(c.env, documentId).announceVersions(documentId)),
          onDocumentCommentsChanged: (documentId, threadId) =>
            runInBackground(relay(c.env, documentId).announceComments(documentId, threadId)),
          callDocumentTool: (documentId, userId, call) =>
            relay(c.env, documentId).callTool(documentId, userId, call),
          callPairedTool: config.agentPairing
            ? (pairing, call) =>
                pairingFor(c.env, pairing, relayJurisdiction).callPairedTool(pairing, call)
            : undefined,
          runInBackground,
          onWebhookQueued: services.onWebhookQueued,
          webhookIPAddresses: false,
          reportError: services.reporter,
          forwardedRequestId: cloudflareRayId
        })
        response = await createCloudServer(app, {
          site: assetSiteFiles(c.env.ASSETS),
          indexingPolicy: config.indexingPolicy,
          publicURL: config.publicURL,
          embedding: config.embeddingEnabled
            ? { allowedOrigins: config.embeddingOrigins }
            : undefined,
          reportError: services.reporter
        }).fetch(c.req.raw)
      } catch (error) {
        services.finish()
        throw error
      }
      return finishAfterResponse(response, () => services.finish())
    })

  const worker: ExportedHandler<CloudflareCloudEnvironment> = {
    fetch: (request, env, context) =>
      inMaintenance(env) ? maintenanceResponse(request) : router.fetch(request, env, context),

    async scheduled(_controller, env, context) {
      if (inMaintenance(env)) return
      try {
        await runScheduled(await prepare(env), env, context)
      } catch (error) {
        await reportCloudError(reporter(), 'Scheduled run failed', error, { source: 'scheduled' })
        throw error
      }
    }
  }

  return { worker, CollaborationRelayObject: createCloudflareRelayObject(prepare) }
}
