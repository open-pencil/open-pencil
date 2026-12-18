#!/bin/bash
# Run only on the verified DMG produced by the preceding signing step.
set -euo pipefail
[[ $# == 1 && -f $1 && $1 == *.dmg ]] || { echo 'Expected exactly one signed DMG' >&2; exit 1; }
image=$1
requirement='anchor apple generic and identifier "pro.mglabs.openpencil.dmg" and certificate leaf[subject.OU] = "ZT98F5MZ4X" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
codesign --verify --strict -R="$requirement" "$image"
umask 077
temp=$(mktemp -d "${RUNNER_TEMP:-$TMPDIR}/notary.XXXXXX")
trap 'rm -rf "$temp"' EXIT
if [[ -n ${APPLE_API_KEY_BASE64:-}${APPLE_API_KEY_ID:-}${APPLE_API_ISSUER:-} ]]; then
  : "${APPLE_API_KEY_BASE64:?Missing Apple key}" "${APPLE_API_KEY_ID:?Missing Key ID}" "${APPLE_API_ISSUER:?Missing Issuer ID}"
  printf '%s' "$APPLE_API_KEY_BASE64" | base64 -D > "$temp/key.p8"
  auth=(--key "$temp/key.p8" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
else
  : "${APPLE_ID:?Missing App Store Connect credentials}" "${APPLE_PASSWORD:?Missing Apple app-specific password}"
  auth=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id ZT98F5MZ4X)
fi
unset APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER APPLE_ID APPLE_PASSWORD
xcrun notarytool history "${auth[@]}" >/dev/null
xcrun notarytool submit "$image" "${auth[@]}" --no-wait --output-format json > "$temp/submission.json"
id=$(jq -er '.id | strings | select(test("^[0-9a-fA-F-]{36}$"))' "$temp/submission.json")
echo "Apple submission ID: $id"
result=0
xcrun notarytool wait "$id" "${auth[@]}" --timeout 45m --output-format json > "$temp/result.json" || result=$?
status=$(jq -r '.status // "Unknown"' "$temp/result.json") || status=Unknown
if [[ $result != 0 || $status != Accepted ]]; then
  echo "::error::Apple notarization did not complete successfully ($status). Submission $id"
  xcrun notarytool log "$id" "${auth[@]}" | jq '{status, statusSummary, issues}' || true
  exit 1
fi
unset auth
rm -f "$temp/key.p8"
echo "Apple accepted $id"
xcrun stapler staple "$image"
xcrun stapler validate "$image"
codesign --verify --strict -R="$requirement" "$image"
spctl --assess --type open --context context:primary-signature --verbose=2 "$image"
shasum -a 256 "$image"
