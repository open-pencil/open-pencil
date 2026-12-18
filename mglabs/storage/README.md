# OpenPencil behind the MGLabs ingress

The HTTPS ingress returns HTTP 413 for requests over 1 MiB. The VM gateway
accepts 256 MiB, but never sees those requests. SeaweedFS requires at least
5 MiB per non-final multipart part.

Set `OPENPENCIL_STAGE_SMALL_PARTS=on` on the Node Cloud service to issue
presigned PUTs for 1 MiB objects. The existing desktop and browser clients
already support these through the multipart contract. The server assembles
one object at a time, verifies its SHA-256, and writes it via the internal
S3 endpoint. Successful commits and abandoned upload cleanup remove parts.
Keep metadata checksum verification and a maximum upload size of 256 MiB
per object. Ensure the cleanup worker stays enabled.

When the ingress allows at least 32 MiB per PUT, turn off the flag to use
ordinary S3 uploads. Keep the staged completion and abort handlers available
for outstanding uploads until they finish or expire.
