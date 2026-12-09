#!/usr/bin/env bash
# Runs a command inside the Rust toolchain container with the repo mounted at
# /work. The cargo registry is cached in a named volume between runs.
# If you have Rust installed locally you can run the same cargo commands directly.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if ! docker image inspect fontsketch-rust >/dev/null 2>&1; then
  docker build -q -t fontsketch-rust "$ROOT/rust" >/dev/null
fi
exec docker run --rm -v "$ROOT:/work" -v fontsketch-cargo:/usr/local/cargo/registry \
  -w /work/rust fontsketch-rust "$@"
