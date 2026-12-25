---
pageClass: guide
title: Bucket Storage
description: Keep documents and component libraries in your own S3-compatible bucket — AWS S3, Backblaze B2, Cloudflare R2, MinIO, and others.
---

# Bucket Storage

OpenPencil can keep documents in a bucket you own on any S3-compatible service: AWS S3, Backblaze B2, Cloudflare R2, MinIO, and others. There is no OpenPencil server in between; the editor talks to your bucket directly with your own access keys.

A bucket is file storage, not a server: every computer that uses it connects to it with its own keys, the last save of a document wins, and the bucket keeps no permissions or history of its own. To host OpenPencil for a team, with sharing and version history, run [OpenPencil Cloud](../development/cloud) on your own servers.

## Connect a Bucket

Open **Settings → Storage**, select **S3 bucket**, and fill in:

| Field                 | What to enter                                                                     |
| --------------------- | --------------------------------------------------------------------------------- |
| **Endpoint**          | The provider's S3 API URL, including any required path. See the examples below.  |
| **Bucket**            | The bucket name.                                                                  |
| **Region**            | Optional. Left empty, it is read from the endpoint, or `us-east-1` when it can't be. |
| **Addressing style**  | Leave it path-style unless the provider requires virtual-hosted requests, as Alibaba Cloud OSS does. |
| **Access key ID**     | An access key with read, write, list, and delete access to the bucket.            |
| **Secret access key** | The key's secret.                                                                 |

Endpoint examples:

- AWS S3: `https://s3.eu-west-1.amazonaws.com`
- Backblaze B2: `https://s3.eu-central-003.backblazeb2.com`
- Cloudflare R2: `https://<account-id>.r2.cloudflarestorage.com`
- Alibaba Cloud OSS: `https://oss-cn-beijing.aliyuncs.com`, with **Addressing style** set to virtual-hosted
- MinIO: `http://localhost:9000`, or wherever your server listens

Select **Test connection** to check the endpoint, keys, and bucket before saving, then **Save**. OpenPencil adds the bucket to the endpoint itself, as `{endpoint}/{bucket}/{key}` or, when virtual-hosted, `{bucket}.{endpoint}/{key}`, so leave the bucket name out of the endpoint.

Access keys are kept in the system credential store in the desktop app. In the browser they are encrypted in browser storage, or kept only until you close the session when **Settings → General → Remember API keys on this device** is off.

## Allow OpenPencil in CORS

A browser can only reach a bucket that allows requests from the page's origin, so the web app needs a CORS rule on the bucket. The desktop app needs one too: it uploads documents through its web view, though its other requests go out natively.

Add a rule like this one, with the origins you open OpenPencil from. The `tauri` origins are the desktop app's:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
    "AllowedOrigins": [
      "https://cloud.openpencil.dev",
      "tauri://localhost",
      "http://tauri.localhost",
      "https://tauri.localhost"
    ],
    "ExposeHeaders": ["ETag", "Content-Range", "x-amz-request-id", "x-amz-id-2", "x-amz-version-id"],
    "MaxAgeSeconds": 3600
  }
]
```

The web app is moving from app.openpencil.dev to cloud.openpencil.dev: a rule set up for the old address needs the new one added. Set it in the AWS console under the bucket's **Permissions → Cross-origin resource sharing**, in the Cloudflare dashboard under the R2 bucket's **Settings → CORS policy**, or with your provider's CLI. When the rule is missing, **Test connection** in the web app says the browser could not reach the bucket from the current site. In the desktop app it can still succeed, so save a document to check that uploads work.

## Save a Document to Storage

Open or create a document, then choose **File → Save to…**. With no Cloud workspace to choose from, the document is saved straight into the bucket; otherwise pick the bucket from the list. The tab stays bound to it: **Save** and auto-save now write to storage instead of a local file. A local `.fig` you had open keeps its last saved contents.

To open stored documents, select your bucket in Home's sidebar. **New design** with the bucket selected creates a document in it. Home lists every document in the bucket with a preview read from the document itself, so listing a large file downloads only its embedded thumbnail.

## How Saving Works

Saving writes the document on this device first and uploads it in the background, so editing never waits for the network. If an upload fails or you are offline, it is retried with increasing delays, and pending work resumes when you reconnect or change storage settings.

Each document is uploaded whole. When two devices save the same document, the last upload wins.

Documents you have opened stay cached on the device for faster reopening, up to 500 MB. Only copies that are fully uploaded are removed when the cache is full, and they are downloaded again the next time you open them.

## Component Libraries

A document in the bucket can publish its components, styles, and variables as a library, and the bucket's other documents can use it: the library is the document itself, and publishing saves it there. Another computer finds the library once it connects to the same bucket. See [Component Libraries](./component-libraries).

## What's in the Bucket

OpenPencil writes only under one prefix and leaves everything else in the bucket alone:

- `open_pencil_storage/canvases/` — each document as `<id>.fig`, with its name and modification time in `<id>.meta.json`.
- `open_pencil_storage/libraries/` — for each library a document publishes, a small note naming that document.

## Provider Notes

- **Cloudflare R2** needs the exact web app origin in its CORS rule; it does not accept wildcard origins such as `https://*.example.com`.
- **MinIO** answers CORS requests from any origin unless you configure otherwise.
- **`rclone serve s3`** works with two limits. It rejects CORS preflight requests, so the web app, and document uploads from the desktop app, need a reverse proxy in front of it that answers them. It also ignores conditional writes, so concurrent library publishes are not detected.
