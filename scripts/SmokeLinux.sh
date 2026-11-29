#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
version=$(node -p 'require("./package.json").version')
architecture=$(node -p 'process.arch')
cd "$temp"

export NUWA_BRIDGE_HOME="$temp/private"
export PATH=/usr/bin:/bin
unset NODE_PATH NODE_OPTIONS
artifact="$root/release/nuwa-bridge-linux-$architecture.run"

"$artifact" --version | grep -Fx "Nuwa Agent Relay Bridge $version"
"$artifact" --help | grep -F 'Usage: nuwa-bridge' | grep -F 'service-install | service-uninstall'
test ! -e "$NUWA_BRIDGE_HOME"

if LOG_FORMAT=json LOG_LEVEL=info "$artifact" status > "$temp/status.log"; then
    echo 'Unconfigured status unexpectedly succeeded.' >&2
    exit 1
fi

grep -F '"level":"error"' "$temp/status.log"
grep -F '"event":"operation_failed"' "$temp/status.log"
grep -E '"time":"[0-9]{4}-[0-9]{2}-[0-9]{2}T' "$temp/status.log"

test -d "$NUWA_BRIDGE_HOME"
test ! -e "$NUWA_BRIDGE_HOME/config.json"

if "$artifact" service-install > "$temp/service-install.log"; then
    echo 'Unconfigured service install unexpectedly succeeded.' >&2
    exit 1
fi
grep -F 'Complete Bridge setup before installing the service.' "$temp/service-install.log"
