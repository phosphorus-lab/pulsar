#!/bin/sh
set -eu
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
version=$(node -p 'require("./package.json").version')
case "$(uname -sm)" in
    "Linux x86_64") target=linux-x64 ;;
    *) echo "Packaging currently requires an x86-64 Linux build of Pulsar." >&2; exit 1 ;;
esac
analyzer=${VITA_LSP:-"$root/../vita/target/release/vita-lsp"}
if [ ! -x "$analyzer" ]; then
    echo "Build vita-lsp in the sibling Vita checkout or set VITA_LSP to the release executable." >&2
    exit 1
fi
install -Dm755 "$root/build/release/pulsar" bin/pulsar
install -Dm755 "$analyzer" bin/vita-lsp
vsce package --target "$target" --skip-license -o "$root/build/vita-pulsar-$version-$target.vsix"
