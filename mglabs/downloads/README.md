# MGLabs desktop downloads

Use the six OpenPencil-MGLabs archives from the corporate desktop workflow.
Check each archive against its GitHub Actions digest and extract all eight
installers into one staging directory. For run 45852200759 the version is 0.17.0.

```sh
node mglabs/downloads/build.mjs /path/to/staging 0.17.0
```

Copy the versioned installers and SHA256SUMS to /opt/figma/downloads on
figma.vibe.mglabs.pro. Run `sha256sum -c SHA256SUMS` there before replacing
index.html. Keep the versioned files separate from the editor deployment.
Review the signing notice and system requirements when changing the workflow.

The gateway mounts ./downloads at /srv/downloads read-only and includes
downloads.conf inside its server block. Keep the existing is_sso_proxy map
and the same login and email checks as the editor. The editor is built with
`vite build --mode cloud`. Its home link is only enabled on the corporate
host in a browser.
