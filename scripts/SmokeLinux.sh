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

# Exercise the packaged CLI, replacing only the systemd command boundary.
export HOME="$temp/service home"
export XDG_CONFIG_HOME="$HOME/.config"
export NUWA_BRIDGE_HOME="$HOME/private state"
export CLOUDFLARE_ACCOUNT_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export CLOUDFLARE_API_TOKEN=controlled-smoke-token
export TEST_CALLS="$temp/service-calls"
mkdir -p "$NUWA_BRIDGE_HOME" "$temp/bin"

cat > "$NUWA_BRIDGE_HOME/config.json" <<'JSON'
{"session_id":"bridge","canonical":"company/line/main","account_id":"line","recipient_session_id":"assistant","recipient_address":"company/ava/main","access":{"mode":1,"allowed_user_ids":[]},"groups":{"mode":2,"approved_groups":[]},"conversation":{"assistant_name":"小媧","approved_groups":[{"id":"company"}]}}
JSON
printf '{}' > "$NUWA_BRIDGE_HOME/oauth.json"
printf '{}' > "$NUWA_BRIDGE_HOME/line.json"

for command in loginctl systemctl; do
    cat > "$temp/bin/$command" <<'SH'
#!/bin/sh
test -z "$CLOUDFLARE_ACCOUNT_ID$CLOUDFLARE_API_TOKEN" || exit 1
printf '%s %s\n' "$(basename "$0")" "$*" >> "$TEST_CALLS"
SH
    chmod 700 "$temp/bin/$command"
done
export PATH="$temp/bin:$PATH"

# Launch with a relative path to verify the unit stores the persistent executable.
cp "$artifact" "$temp/bridge executable.run"
"./bridge executable.run" service-install
unit="$XDG_CONFIG_HOME/systemd/user/nuwa-bridge.service"
grep -Fx "ExecStart=\"$temp/bridge executable.run\" start" "$unit"
grep -Fx "EnvironmentFile=$NUWA_BRIDGE_HOME/decision.env" "$unit"
test "$(stat -c '%a' "$NUWA_BRIDGE_HOME/decision.env")" = 600
grep -Fx 'systemctl --user enable --now nuwa-bridge.service' "$TEST_CALLS"
systemd-analyze verify "$unit"

"./bridge executable.run" service-uninstall
test ! -e "$unit"
test -f "$NUWA_BRIDGE_HOME/config.json"
test -f "$NUWA_BRIDGE_HOME/decision.env"
grep -Fx 'systemctl --user disable --now nuwa-bridge.service' "$TEST_CALLS"
