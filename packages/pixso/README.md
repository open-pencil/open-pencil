# Experimental PIX interchange

This private package contains the PIX archive reader and writer, the FIG-to-PIX record projection, and the PIX-to-SceneGraph adapter. The CLI exposes both directions through [`openpencil convert`](../docs/developers/cli/convert/index.md#experimental-fig-pix). The editor does not enable these conversions.

The archive codec uses the embedded schema for Kiwi v10.01 and v10.04 files. FIG-to-PIX conversion accepts a separately supplied normalized v10.04 schema. Neither path requires a remote service. Use local trusted archives and consult the diagnostics before relying on converted content.

Run the synthetic tests from this package with `bun test tests`.
