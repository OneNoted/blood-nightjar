#!/bin/sh
set -eu

script=$(mktemp)
curl -fsSL --retry 3 https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh -o "$script"
sh "$script"
rm "$script"
if [ -n "${GITHUB_PATH:-}" ]; then echo "$HOME/.blood/bin" >> "$GITHUB_PATH"; fi
"$HOME/.blood/bin/blood" --version
