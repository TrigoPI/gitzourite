#!/bin/sh
# Builds GitZourite.app and packs it into a .zip that can be shared as is.
# Tauri has no zip bundle target, so the .app bundle is built alone and then
# compressed with ditto: unlike `zip -r`, ditto keeps the bundle's symlinks,
# extended attributes and code signature, without which macOS reports the app
# as damaged once unzipped.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/src-tauri/tauri.conf.json"

product=$(node -p "require(process.argv[1]).productName" "$config")
version=$(node -p "require(process.argv[1]).version" "$config")
arch=$(uname -m)

bundle_dir="$root/src-tauri/target/release/bundle"
app="$bundle_dir/macos/$product.app"
zip_dir="$bundle_dir/zip"
archive="$zip_dir/$product-$version-$arch.zip"

cd "$root"
pnpm tauri build --bundles app

mkdir -p "$zip_dir"
rm -f "$archive"
ditto -c -k --keepParent "$app" "$archive"

echo "$archive"
