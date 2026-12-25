#!/usr/bin/env bash
# Usage: bash scripts/test-install-linux.sh IMAGE VERSION [PREVIOUS_VERSION]
# Set DOCKER_DEFAULT_PLATFORM=linux/amd64 or linux/arm64 to select architecture.
set -euo pipefail
cd "$(dirname "$0")/.."
image=${1:?provide a Debian or Ubuntu image}
version=${2:?provide a published version}
docker run --rm --init -i -e VERSION="$version" -e PREVIOUS="${3:-}" "$image" bash -ec '
  cat > /tmp/install.sh
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -yqq --no-install-recommends curl ca-certificates sudo util-linux >/dev/null
  useradd -m tester
  echo "tester ALL=(ALL) NOPASSWD: ALL" >/etc/sudoers.d/tester
  cd /home/tester
  runuser -u tester -- bash -e << "TEST"
export PATH="$HOME/.local/bin:$PATH"
for tool in uv python3 rsync; do
  if command -v "$tool"; then echo "Unexpected preinstalled $tool"; exit 1; fi
done
if [[ -e /etc/debian_version ]] && grep -qx ID=debian /etc/os-release && command -v ps; then exit 1; fi
boot_time() {
  local result
  result=$(curl -fsS --max-time 5 http://127.0.0.1:8000/health) || return 1
  local pattern="\"boot_time\":[[:space:]]*\"([^\"]+)\""
  [[ "$result" == *\"status\":\"ok\"* && "$result" =~ $pattern ]] || return 1
  echo "${BASH_REMATCH[1]}"
}
install_version() {
  export RELEASE="$1"
  # Provide a real terminal for package, uv and Python confirmations.
  printf "y\ny\ny\n" | timeout 180 script -qec "bash /tmp/install.sh --version \"\$RELEASE\"" /dev/null
  uv tool list | grep -Fx "agentsquid v$RELEASE"
  rsync --version >/dev/null
  ps -p "$$" -o command= >/dev/null
  boot_time
}
if [[ -n "$PREVIOUS" ]]; then
  install_version "$PREVIOUS"
  previous_boot=$(boot_time)
  sleep 1
fi
install_version "$VERSION"
boot=$(boot_time)
[[ "$boot" != "${previous_boot:-}" ]]
sleep 1
agentsquid restart
after=$(boot_time)
[[ "$boot" != "$after" ]]
agentsquid stop
# An HTTP error or timeout does not prove the listener stopped.
rc=0
curl -s --max-time 5 -o /dev/null http://127.0.0.1:8000/health || rc=$?
if (( rc != 7 )); then
  echo "Expected connection refusal after stop, got curl exit $rc" >&2
  exit 1
fi
echo "Passed $VERSION on $(uname -m)"
TEST
' < install.sh | sed -E 's/#code=[^[:space:]]+/#code=REDACTED/g'
