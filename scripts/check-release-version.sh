#!/bin/sh
# Fails unless the release tag given as $1 (vX.Y.Z) names the version that
# package.json, tauri.conf.json and Cargo.toml all declare. Tauri stamps the
# app with tauri.conf.json's version, so a tag that disagrees with it would
# publish an archive whose name and About box contradict the release.
set -eu

tag=${1:?usage: check-release-version.sh vX.Y.Z}
root=$(cd "$(dirname "$0")/.." && pwd)

expected=${tag#v}
if [ "$expected" = "$tag" ]; then
  echo "The tag $tag must start with v, as in v$tag." >&2
  exit 1
fi

package=$(node -p "require(process.argv[1]).version" "$root/package.json")
tauri=$(node -p "require(process.argv[1]).version" "$root/src-tauri/tauri.conf.json")
cargo=$(sed -n 's/^version = "\(.*\)"$/\1/p' "$root/src-tauri/Cargo.toml" | head -n 1)

status=0
for pair in "package.json:$package" "src-tauri/tauri.conf.json:$tauri" "src-tauri/Cargo.toml:$cargo"; do
  file=${pair%%:*}
  version=${pair#*:}
  if [ "$version" != "$expected" ]; then
    echo "$file declares $version, the tag $tag expects $expected." >&2
    status=1
  fi
done
exit $status
