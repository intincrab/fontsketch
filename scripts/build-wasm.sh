#!/usr/bin/env bash
# Builds the Rust matcher to WebAssembly and copies it to public/matcher.wasm.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
"$ROOT/scripts/rust.sh" cargo build --release -p fontsketch-wasm --target wasm32-unknown-unknown
cp "$ROOT/rust/target/wasm32-unknown-unknown/release/fontsketch_wasm.wasm" "$ROOT/public/matcher.wasm"
echo "public/matcher.wasm: $(wc -c < "$ROOT/public/matcher.wasm") bytes"
