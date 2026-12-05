#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
ext=$(pwd)
version=$(node -p 'require("./package.json").version')
vsix="${1:-$ext/../../build/vita-pulsar-$version-linux-x64.vsix}"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/workspace"
echo 'fn broken(){ call(' > "$work/workspace/example.vita"
code --user-data-dir "$work/profile" --extensions-dir "$work/extensions" --install-extension "$vsix"
code --wait --user-data-dir "$work/profile" --extensions-dir "$work/extensions" \
    --disable-gpu --disable-workspace-trust --skip-welcome --skip-release-notes \
    --extensionDevelopmentPath="$ext/test/host" --extensionTestsPath="$ext/test/session.js" \
    "$work/workspace"
if [ ! -f "$work/workspace/passed" ]; then
    echo "The extension host did not complete the editor session." >&2
    find "$work/profile/logs" -name 'exthost.log' -exec tail -25 {} \;
    exit 1
fi
echo 'Verified syntax highlighting, diagnostics and Outline in VS Code.'
