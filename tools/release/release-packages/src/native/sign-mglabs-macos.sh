#!/bin/bash
# Run from the repository root. CI imports a P12 only in the isolated signing job.
set -euo pipefail
case "$1" in
  macos-apple-silicon) arch=arm64 ;;
  macos-intel) arch=x86_64 ;;
  *) exit 2 ;;
esac
version=$(plutil -extract version raw desktop/tauri.mglabs.conf.json)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
name="OpenPencil-MGLabs_${version}_$1.dmg"
source_dmg="$2/$name"
dest="$3/$name"
test -f "$source_dmg"
test ! -e "$dest"
mkdir -p "$3"
temp=$(mktemp -d "${RUNNER_TEMP:-$TMPDIR}/openpencil.XXXXXX")
mp="$temp/mount"
stage="$temp/stage"
keychain=
mounted=no
cleanup() {
  if [[ -n $keychain ]]; then security delete-keychain "$keychain" || true; fi
  if [[ $mounted == yes ]]; then hdiutil detach "$mp" || return; fi
  rm -rf "$temp"
}
trap cleanup EXIT
mount_image() {
  hdiutil verify "$1" >/dev/null
  hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mp" "$1"
  mounted=yes
}
check_app() {
  local app="$1" plist="$1/Contents/Info.plist"
  test "$(plutil -extract CFBundleIdentifier raw "$plist")" = pro.mglabs.openpencil
  test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$version"
  test "$(plutil -extract CFBundleExecutable raw "$plist")" = OpenPencilMGLabs
  test "$(lipo -archs "$app/Contents/MacOS/OpenPencilMGLabs")" = "$arch"
}
mkdir "$mp" "$stage"
mount_image "$source_dmg"
app="$stage/OpenPencil MGLabs.app"
ditto "$mp/OpenPencil MGLabs.app" "$app"
hdiutil detach "$mp"
mounted=no
check_app "$app"
keys=()
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  : "${MACOS_DEVELOPER_ID_P12:?Missing P12}" "${MACOS_DEVELOPER_ID_PASSWORD:?Missing password}"
  umask 077
  keychain="$temp/signing.keychain-db"
  password=$(openssl rand -hex 32)
  security create-keychain -p "$password" "$keychain"
  security unlock-keychain -p "$password" "$keychain"
  security list-keychains -d user -s "$keychain"
  printf '%s' "$MACOS_DEVELOPER_ID_P12" | base64 -D > "$temp/cert.p12"
  security import "$temp/cert.p12" -k "$keychain" -P "$MACOS_DEVELOPER_ID_PASSWORD" -T /usr/bin/codesign
  unset MACOS_DEVELOPER_ID_P12 MACOS_DEVELOPER_ID_PASSWORD
  rm -f "$temp/cert.p12"
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
  unset password
  keys=(--keychain "$keychain")
  umask 022
fi
id=$(security find-identity -v -p codesigning ${keychain:+"$keychain"} | awk '/Developer ID Application: UPWAKE[.]ME LTD \(ZT98F5MZ4X\)/ {print $2}')
[[ $id =~ ^[A-F0-9]{40}$ ]] || { echo 'Expected one valid UPWAKE Developer ID Application identity'; exit 1; }
codesign --force --options runtime --timestamp --entitlements desktop/Entitlements.plist ${keys[@]+"${keys[@]}"} --sign "$id" "$app"
ln -s /Applications "$stage/Applications"
cat > "$stage/Install.txt" <<'TEXT'
Install for your account only: open Finder, press Shift-Command-H and create
an Applications folder if needed. Drag OpenPencil MGLabs.app into that folder.
The Applications shortcut on this disk installs for all users and may require admin rights.

Установка только для себя: в Finder нажмите Shift-Command-H, создайте папку
Applications, если её ещё нет, и перенесите туда OpenPencil MGLabs.app.
Ярлык Applications на этом диске ведёт в общую папку и может потребовать прав администратора.
TEXT
image="$temp/signed.dmg"
hdiutil create -srcfolder "$stage" -volname 'OpenPencil MGLabs' -fs HFS+ -format UDZO "$image"
codesign --timestamp ${keys[@]+"${keys[@]}"} --sign "$id" --identifier pro.mglabs.openpencil.dmg "$image"
requirement='anchor apple generic and certificate leaf[subject.OU] = "ZT98F5MZ4X" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
codesign --verify --strict -R="$requirement and identifier \"pro.mglabs.openpencil.dmg\"" "$image"
mount_image "$image"
app="$mp/OpenPencil MGLabs.app"
check_app "$app"
codesign --verify --deep --strict -R="$requirement and identifier \"pro.mglabs.openpencil\"" "$app"
codesign -dv --verbose=4 "$app" 2>&1 | grep -F '(runtime)'
for item in "$image" "$app"; do
  codesign -dv --verbose=4 "$item" 2>&1 | grep '^Timestamp='
done
hdiutil detach "$mp"
mounted=no
mv "$image" "$dest"
