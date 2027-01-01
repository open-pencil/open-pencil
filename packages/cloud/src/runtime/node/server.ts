import { defaultRelayURL } from '#cloud/contract'
import { createPostgresCloudDatabase } from '#cloud/runtime/postgres/database'
import { createCloudErrorReporter } from '#cloud/runtime/posthog/errors'
import { createS3ObjectStore } from '#cloud/runtime/s3/objects'
import { createCloudServer, type SiteFiles } from '#cloud/runtime/site/server'
import {
  createCloudApp,
  createLoggingErrorReporter,
  loadServicesSigningKey,
  createCloudAuthenticationRuntime,
  createAgentPairingHub,
  createCollaborationRelay,
  createCollaborationStateStore,
  cleanupPassOptions,
  createCleanupServices,
  createConfiguredCloudPolicy,
  relayDocumentLookups,
  reportCloudError,
  startCleanupWorker,
  startPeriodicWorker,
  startTransactionalEmailWorker,
  createWebhookDeliveries,
  writeJSONLine,
  type CloudErrorReporter,
  type CloudServerConfig
} from '#cloud/server'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'

import { MAX_COLLAB_MESSAGE_BYTES } from '@open-pencil/collab'

import { migratedNodeCloudDatabase } from './bootstrap'
import { loadNodeCloudServerConfig } from './config'
import { createNodeTransactionalEmailRuntime } from './email/runtime'
import { listen } from './listen'
import { attachCollaborationRelay } from './relay'
import { proxyRequestId } from './request-id'
import { developmentSiteFiles, nodeSiteFiles } from './site'
import { createNodeWebhookTransport } from './webhooks'

export type NodeCloudServerOptions = {
  environment?: Readonly<Record<string, string | undefined>>
  port?: number
}

/** The site the server serves: a build, or in `cloud:dev` a development server's source. */
function siteFiles(
  environment: Readonly<Record<string, string | undefined>>
): SiteFiles | undefined {
  const developmentSite = environment.OPENPENCIL_CLOUD_DEV_SITE_URL
  if (developmentSite) return developmentSiteFiles(developmentSite)
  const siteDirectory = environment.OPENPENCIL_CLOUD_SITE_DIR
  if (siteDirectory) return nodeSiteFiles(siteDirectory)
  console.warn(
    '[Cloud] OPENPENCIL_CLOUD_SITE_DIR is not set; the editor and sign-in pages are off.'
  )
  return undefined
}

/**
 * Starts the server. Once the config parses, a startup that fails, such as a migration, a signing
 * key, or a port that cannot be bound, is reported before it is thrown; a config that does not
 * parse has no error tracking to report to.
 */
export async function startNodeCloudServer(options: NodeCloudServerOptions = {}) {
  const environment = options.environment ?? process.env
  const config = await loadNodeCloudServerConfig(environment)
  const reportError = createLoggingErrorReporter(
    writeJSONLine,
    createCloudErrorReporter(config, 'node')
  )
  try {
    return await startConfiguredServer(config, environment, options, reportError)
  } catch (error) {
    await reportCloudError(reportError, 'Starting the server failed', error, { source: 'setup' })
    throw error
  }
}

async function startConfiguredServer(
  config: CloudServerConfig,
  environment: Readonly<Record<string, string | undefined>>,
  options: NodeCloudServerOptions,
  reportError: CloudErrorReporter | undefined
) {
  console.log('[Cloud] Connecting to PostgreSQL and applying migrations')
  const { database } = await migratedNodeCloudDatabase(config)
  // Before any worker starts, so a key that cannot sign leaves nothing running.
  const servicesSigningKey = await loadServicesSigningKey(config).catch(async (error: unknown) => {
    await database.destroy()
    throw error
  })
  const objects = createS3ObjectStore(config)
  const {
    email,
    invitationOutbox,
    transport: emailTransport
  } = createNodeTransactionalEmailRuntime(config, database)
  // The adapter that serves for as long as the server runs checks the schema once it starts.
  const { auth, enrollment } = createCloudAuthenticationRuntime(config, database, email, {
    validateSchema: true,
    fetchClientMetadata: fetchClientMetadataResource
  })
  const policy = createConfiguredCloudPolicy(config, database)
  // Cleanup sweeps may run longer than a request should, so they have a connection of their own
  // without the statement timeout.
  const cleanupDatabase = config.cleanupEnabled
    ? createPostgresCloudDatabase({
        connectionString: config.databaseURL,
        statementTimeoutMs: null
      })
    : undefined
  const cleanup = cleanupDatabase
    ? startCleanupWorker(
        createCleanupServices(
          config,
          cleanupDatabase,
          objects,
          policy,
          reportError,
          emailTransport ? email : undefined
        ),
        {
          ...cleanupPassOptions(config),
          intervalMs: config.cleanupIntervalMs,
          onError: (error) =>
            void reportCloudError(reportError, 'Cleanup worker failed', error, {
              source: 'cleanup'
            })
        }
      )
    : undefined
  // Tabs of this server's editor pair with coding agents through it, where the deployment lets them.
  const pairing = config.agentPairing
    ? createAgentPairingHub({
        maximumMessageBytes: config.technicalLimits.maximumCollaborationMessageBytes,
        maximumAnswerBytes: MAX_COLLAB_MESSAGE_BYTES
      })
    : undefined
  const relay = createCollaborationRelay({
    authSecret: config.authSecret,
    store: createCollaborationStateStore(database, objects),
    maximumMessageBytes: config.technicalLimits.maximumCollaborationMessageBytes,
    maximumConnectionsPerRoom: config.technicalLimits.maximumConnectionsPerRoom,
    onError: (message, error, { userId, ...resources } = {}) =>
      void reportCloudError(reportError, message, error, {
        source: 'relay',
        resources,
        ...(userId && { userId })
      }),
    ...relayDocumentLookups(database, policy, config.deployment)
  })
  const site = siteFiles(environment)
  const webhookDeliveries = createWebhookDeliveries(database, config, {
    transport: createNodeWebhookTransport({
      allowPrivateAddresses: config.webhookAllowPrivateAddresses
    }),
    policy,
    email: emailTransport ? email : undefined
  })
  const webhookWorker = startPeriodicWorker({
    intervalMs: config.webhookIntervalMs,
    run: () =>
      webhookDeliveries.deliverPending({
        batchSize: config.webhookBatchSize,
        leaseDurationMs: config.webhookLeaseDurationMs
      }),
    onError: (error) =>
      void reportCloudError(reportError, 'Webhook worker failed', error, { source: 'webhooks' })
  })
  // A delivery queued by a request goes out right after it, not at the worker's next pass; the
  // claim keeps a pass that runs meanwhile from sending it twice. Shutdown waits for these passes,
  // so none loses its result to a closed database.
  let sendSoon: ReturnType<typeof setTimeout> | undefined
  const sending = new Set<Promise<unknown>>()
  const sendWebhooksSoon = () => {
    if (sendSoon) return
    sendSoon = setTimeout(() => {
      sendSoon = undefined
      const pass = webhookWorker
        .runOnce()
        .catch(
          (error: unknown) =>
            void reportCloudError(reportError, 'Webhook delivery failed', error, {
              source: 'webhooks'
            })
        )
        .finally(() => sending.delete(pass))
      sending.add(pass)
    }, 0)
  }
  const app = createCloudApp({
    config,
    database,
    auth,
    objects,
    invitationOutbox,
    transactionalEmail: email,
    enrollment,
    servicesSigningKey,
    relayURL: config.relayURL ?? defaultRelayURL(config.publicURL),
    onDocumentRestored: (documentId) => relay.startOver(documentId),
    onDocumentTakenDown: (documentId) => relay.closeDocument(documentId),
    onDocumentVersionsChanged: (documentId) => relay.announceVersions(documentId),
    onDocumentCommentsChanged: (documentId, threadId) =>
      relay.announceComments(documentId, threadId),
    callDocumentTool: (documentId, userId, call) => relay.callTool(documentId, userId, call),
    callPairedTool: pairing && ((pairingId, call) => pairing.call(pairingId, call)),
    servesSite: Boolean(site),
    onWebhookQueued: sendWebhooksSoon,
    reportError,
    forwardedRequestId: proxyRequestId
  })
  const emailWorker = emailTransport
    ? startTransactionalEmailWorker(email, {
        batchSize: config.emailBatchSize,
        intervalMs: config.emailIntervalMs,
        leaseDurationMs: config.emailLeaseDurationMs,
        maximumAttempts: config.emailMaximumAttempts,
        onError: (error) =>
          void reportCloudError(reportError, 'Email worker failed', error, { source: 'email' })
      })
    : undefined
  const cloudServer = createCloudServer(app, {
    site,
    indexingPolicy: config.indexingPolicy,
    publicURL: config.publicURL,
    embedding: config.embeddingEnabled ? { allowedOrigins: config.embeddingOrigins } : undefined,
    reportError,
    forwardedRequestId: proxyRequestId
  })
  const server = await listen(
    async (request) => cloudServer.fetch(request),
    options.port ?? Number(environment.PORT ?? 8787),
    environment.HOST ?? '0.0.0.0'
  )
  const relayListener = attachCollaborationRelay(
    server.http,
    relay,
    config.technicalLimits.maximumCollaborationMessageBytes,
    pairing
  )
  return {
    app,
    database,
    url: server.url,
    async stop() {
      await relayListener.close()
      await server.close()
      await cleanup?.stop()
      await cleanupDatabase?.destroy()
      await emailWorker?.stop()
      clearTimeout(sendSoon)
      await webhookWorker.stop()
      await Promise.allSettled(sending)
      await database.destroy()
    }
  }
}
