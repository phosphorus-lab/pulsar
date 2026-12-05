#!/bin/sh
set -eu
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
version=$(node -p 'require("./package.json").version')
case "$(uname -sm)" in
    "Linux x86_64") target=linux-x64 ;;
    *) echo "Packaging currently requires an x86-64 Linux build of Pulsar." >&2; exit 1 ;;
esac
analyzer=${PULSAR_LSP:-${VITA_LSP:-"$root/target/release/pulsar-lsp"}}
if [ ! -x "$analyzer" ]; then
    echo "Run cargo build --release -p pulsar-lsp in the Pulsar checkout or set PULSAR_LSP to the release executable." >&2
    exit 1
fi
install -Dm755 "$root/build/release/pulsar" bin/pulsar
install -Dm755 "$analyzer" bin/pulsar-lsp
stdlib=${VITA_STDLIB:-"$root/../vita/planets"}
if [ ! -d "$stdlib" ]; then
    echo "Set VITA_STDLIB to the matching Vita standard-library planets directory." >&2
    exit 1
fi
# Rebuild the generated source bundle so removed modules cannot survive a repack.
rm -rf -- share/vita/stdlib
for manifest in "$stdlib"/*/venus.toml; do
    planet=${manifest%/venus.toml}
    destination="share/vita/stdlib/${planet##*/}"
    install -Dm644 "$manifest" "$destination/venus.toml"
    cp -R -- "$planet/src" "$destination/src"
done
vsce package --target "$target" --skip-license -o "$root/build/vita-pulsar-$version-$target.vsix"
