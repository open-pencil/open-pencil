import { parseCloudServerConfig, type CloudServerConfig } from '#cloud/server'

/** A self-hosted deployment's settings, with `overrides` as its environment would name them. */
export function cloudTestConfig(overrides: Record<string, unknown> = {}): CloudServerConfig {
  return parseCloudServerConfig({
    deployment: 'self-hosted',
    publicURL: 'http://localhost:8787',
    databaseURL: 'postgresql://test:test@localhost/test',
    authSecret: 'integration-test-secret-at-least-32-characters',
    s3Endpoint: 'http://localhost:9000',
    s3Region: 'us-east-1',
    s3Bucket: 'openpencil',
    s3AccessKeyId: 'openpencil',
    s3SecretAccessKey: 'openpencil-secret',
    ...overrides
  })
}
