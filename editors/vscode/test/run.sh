#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
ext=$(pwd)
version=$(node -p 'require("./package.json").version')
vsix="${1:-$ext/../../build/vita-pulsar-$version-linux-x64.vsix}"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/workspace/crates/codegen/src" "$work/workspace/runtime/bootstrap"
touch "$work/workspace/crates/codegen/src/bootstrap.rs"
cat > "$work/workspace/runtime/bootstrap/host_services.vita" <<'VITA'
fn fill_entropy(address: usize, length: usize) -> i64 {
    $count = entropy_read(address, length);
    count
}
VITA
mkdir -p "$work/workspace/planets/mem/src"
cat > "$work/workspace/venus.toml" <<'TOML'
[project]
name = "editor"
[target.editor]
entry = "example.vita"
[dependencies]
helpers = "planets/helpers"
[workspace.members]
mem = "planets/mem"
TOML
cat > "$work/workspace/planets/mem/venus.toml" <<'TOML'
[project]
namespace = "stdlib"
name = "mem"
TOML
cat > "$work/workspace/planets/mem/src/lib.vita" <<'VITA'
#stdlib::storage;
@fn clone(value) { storage::clone(value) }
VITA
mkdir -p "$work/workspace/planets/helpers"
cat > "$work/workspace/planets/helpers/venus.toml" <<'TOML'
[project]
name = "helpers"
[lib]
TOML
cat > "$work/workspace/planets/helpers/lib.vita" <<'VITA'
// Adds a delta.
@fn add(x: i32, n: i32) -> i32 { x + n }
VITA
echo 'fn broken(){ call(' > "$work/workspace/example.vita"
code --user-data-dir "$work/profile" --extensions-dir "$work/extensions" --install-extension "$vsix"
code --wait --user-data-dir "$work/profile" --extensions-dir "$work/extensions" \
    --disable-gpu --disable-workspace-trust --skip-welcome --skip-release-notes \
    --extensionDevelopmentPath="$ext/test/host" --extensionTestsPath="$ext/test/session.js" \
    "$work/workspace"
if [ ! -f "$work/workspace/passed" ]; then
    echo "The extension host did not complete the editor session." >&2
    if [ -f "$work/workspace/failure" ]; then cat "$work/workspace/failure" >&2; fi
    find "$work/profile/logs" -name 'exthost.log' -exec tail -25 {} \;
    exit 1
fi
echo 'Verified syntax, Outline, compiler diagnostics and symbol hover and navigation in VS Code.'
