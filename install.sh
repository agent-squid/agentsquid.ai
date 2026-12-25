#!/usr/bin/env bash
set -euo pipefail

fail() { printf 'Error: %s\n' "$1" >&2; exit 1; }
usage() { echo 'Usage: install.sh [--pre|--rc] [--version VERSION] [--verbose]'; }

verbose=0
spec=agentsquid
policy=disallow
while (( $# )); do
  case "$1" in
    --verbose) verbose=1 ;;
    --pre|--rc) policy=allow ;;
    --version|--version=*)
      if [[ "$1" == --version ]]; then shift; version=${1:-}; else version=${1#*=}; fi
      [[ "$version" =~ ^[vV]?[0-9][0-9a-zA-Z.!_+-]*$ ]] ||
        fail "--version requires an exact version, such as 0.1.1rc2"
      spec="agentsquid==$version" ;;
    -h|--help) usage; exit 0 ;;
    *) usage; fail "Unknown option: $1" ;;
  esac
  shift
done
[[ "$spec" == agentsquid ]] || policy=explicit

confirm() (
  local answer
  # Piped installs use stdin for the script; read consent from the terminal.
  # Keep the descriptor in a subshell so it closes on every return path.
  { exec 3<> /dev/tty; } 2>/dev/null || return 1
  [[ -t 3 ]] || return 1
  printf '  %s [Y/n] ' "$1" >&3
  read -r answer <&3 || return 1
  case "$answer" in ""|y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
)

# Keep confirmation and server output outside this wrapper.
run_install() {
  local output rc
  if (( verbose )); then
    "$@"
    return $?
  fi
  output=$("$@" 2>&1) && return 0
  rc=$?
  printf '%s\n' "$output" | tail -n 5 >&2
  echo "Use --verbose for the full installation log." >&2
  return "$rc"
}

ensure_system_tools() {
  local -a packages=()
  rsync --version >/dev/null 2>&1 || packages+=(rsync)
  # Match the PID check used by agentsquid stop, including on BusyBox hosts.
  local need_ps=0
  ps -p "$$" -o command= >/dev/null 2>&1 || need_ps=1
  (( ${#packages[@]} || need_ps )) || return 0
  local manager install_status=0
  local -a install_cmd
  for manager in apt-get dnf yum apk brew; do
    command -v "$manager" >/dev/null || continue
    if (( need_ps )); then
      case "$manager" in
        dnf|yum) packages+=(procps-ng) ;;
        brew) fail "Restore the system ps command in PATH and retry." ;;
        *) packages+=(procps) ;;
      esac
    fi
    case "$manager" in
      apk) install_cmd=(apk add "${packages[@]}") ;;
      brew) install_cmd=(brew install "${packages[@]}") ;;
      *) install_cmd=("$manager" install -y "${packages[@]}") ;;
    esac
    if [[ "$manager" != brew && "$EUID" != 0 ]]; then
      command -v sudo >/dev/null || fail "Ask an administrator to install ${packages[*]} and retry."
      install_cmd=(sudo "${install_cmd[@]}")
    fi
    confirm "AgentSquid needs ${packages[*]}. Run ${install_cmd[*]}?" ||
      fail "Install ${packages[*]} with '${install_cmd[*]}' and retry."
    # A pending package can fail configuration even after the tools are installed.
    echo "Installing ${packages[*]}..."
    run_install "${install_cmd[@]}" || install_status=$?
    rsync --version >/dev/null 2>&1 ||
      fail "Cannot run rsync. Check the package manager output and PATH, then retry."
    ps -p "$$" -o command= >/dev/null 2>&1 ||
      fail "Cannot inspect processes with ps. Install a compatible ps and check PATH."
    if (( install_status != 0 )); then
      echo "Warning: $manager exited with code $install_status, but the required tools work. Continuing. Review the package errors above." >&2
    fi
    return 0
  done
  fail "Install rsync and a compatible ps with your system package manager and retry."
}

# Parse the whole setup before running it so a truncated curl | bash cannot
# partially install. Child processes must not consume the script on stdin.
{
original_path=$PATH
export PATH="$PATH:$HOME/.local/bin"
[[ -d "$HOME" && -w "$HOME" ]] || fail "Check permissions on $HOME."
echo "[1/3] Checking prerequisites..."
ensure_system_tools
if ! command -v uv >/dev/null; then
  confirm "Install uv for your user account?" ||
    fail "Install uv from https://docs.astral.sh/uv/ and retry."
  echo "Installing uv..."
  installer=$(mktemp -t agentsquid-uv.XXXXXX)
  trap 'rm -f "$installer"' EXIT
  curl -fsSL https://astral.sh/uv/install.sh -o "$installer" &&
    UV_INSTALL_DIR="$HOME/.local/bin" UV_NO_MODIFY_PATH=1 run_install sh "$installer" ||
    fail "Could not install uv. Check network access and certificate trust."
  rm -f "$installer"
  trap - EXIT
fi
if ! uv --version >/dev/null; then
  broken_uv=$(command -v uv || true)
  local_uv="$HOME/.local/bin/uv"
  if [[ -z "$broken_uv" || "$broken_uv" -ef "$local_uv" ]] || ! "$local_uv" --version 2>/dev/null; then
    fail "Cannot run ${broken_uv:-uv}. Repair your uv installation or check PATH and retry."
  fi
  # The server also needs the working uv for upgrades on restart.
  export PATH="$HOME/.local/bin:$original_path"
  printf 'Cannot run %s. Using %s instead. Check PATH in future shells.\n' "$broken_uv" "$local_uv" >&2
fi
# uv creates tool environments without the OS's venv or ensurepip packages.
# Prefer managed Python, then try a compatible interpreter outside project venvs.
find_python() {
  python=$(uv python find --system "$1" --no-python-downloads "$2" 2>/dev/null) || return 1
  "$python" -I -c 'import sqlite3, ssl; ssl.create_default_context()' 2>/dev/null
}
if ! find_python --managed-python '>=3.10' && ! find_python --no-managed-python '>=3.10'; then
  confirm "Download Python 3.13 with uv?" || fail "Run uv python install 3.13 and retry."
  echo "Downloading Python 3.13..."
  run_install uv python install 3.13 || fail "Could not download Python 3.13."
  find_python --managed-python 3.13 ||
    fail "Python 3.13 must run with SQLite and SSL support. Check the installation with uv python list."
fi

# Older uv releases only have a global prerelease policy. An explicit
# prerelease lower bound opts in AgentSquid without opting in its dependencies.
install_help=$(uv tool install --help) || fail "Update uv to a version with tool support."
if [[ "$install_help" == *--prerelease-package* ]]; then
  release_args=(--prerelease-package "agentsquid=$policy")
elif [[ "$policy" == allow ]]; then
  spec='agentsquid>=0.dev0'
  release_args=(--prerelease explicit)
else
  release_args=(--prerelease "$policy")
fi

tools=$(uv tool dir)
bin=$(uv tool dir --bin)
cli="$bin/agentsquid"
installed="$tools/agentsquid/bin/agentsquid"
existing=no
if [[ -f "$tools/agentsquid/uv-receipt.toml" || -f "$installed" ]]; then existing=yes; fi

# -ef cannot identify a dangling link left by an interrupted installation.
points_to_tool() {
  local target relative
  [[ -L "$cli" ]] || return 1
  [[ "$cli" -ef "$1" ]] && return 0
  target=$(readlink "$cli") || return 1
  [[ "$target" == "$1" ]] && return 0
  [[ "$target" != /* ]] || return 1
  relative=$("$python" -I -c 'import os, sys; print(os.path.relpath(os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])))' "$1" "$bin") || return 1
  [[ "$target" == "$relative" ]]
}

# Only move a shortcut proven to belong to pipx. Keep its environment for rollback.
prepare_pipx_migration() {
  local venvs old
  venvs=$(pipx environment --value PIPX_LOCAL_VENVS 2>/dev/null) || venvs=''
  old="$venvs/agentsquid/bin/agentsquid"
  if [[ -n "$venvs" && -f "$old" ]]; then existing=yes; fi
  if [[ -z "$venvs" ]] || ! points_to_tool "$old"; then
    # pipx may be missing or using a different home than the original install.
    # Only migrate a legacy target with both the pipx layout and its receipt.
    [[ -L "$cli" ]] || return 0
    old=$(readlink "$cli") || return 0
    [[ "$old" == /* ]] || old="$bin/$old"
    [[ "$old" == */venvs/agentsquid/bin/agentsquid &&
       -f "${old%/bin/agentsquid}/pipx_metadata.json" ]] || return 0
  fi
  # A broken shortcut can still belong to a running server.
  existing=yes
  save_shortcut
}

save_shortcut() {
  backup=$(mktemp -d "$bin/.agentsquid-migration.XXXXXX")
  mv "$cli" "$backup/agentsquid"
}

finish_migration() {
  [[ -n "$backup" ]] || return 0
  if [[ "$ready" == yes ]]; then
    rm -f "$backup/agentsquid"
  elif [[ ! -e "$cli" && ! -L "$cli" ]] || points_to_tool "$installed"; then
    mv -f "$backup/agentsquid" "$cli"
    echo "Restored the previous shortcut at $cli." >&2
  else
    echo "Previous shortcut saved at $backup/agentsquid" >&2
    return 0
  fi
  rmdir "$backup"
}

backup=''
ready=no
trap finish_migration EXIT
prepare_pipx_migration
if [[ -e "$cli" || -L "$cli" ]]; then
  points_to_tool "$installed" ||
    fail "Existing command at $cli. Check its owner or set UV_TOOL_BIN_DIR and retry."
  existing=yes
  # Without its receipt uv refuses to replace even its own shortcut.
  if [[ ! -f "$tools/agentsquid/uv-receipt.toml" ]]; then
    save_shortcut
  fi
fi

echo "[2/3] Installing $spec..."
run_install uv tool install --no-python-downloads --upgrade --reinstall-package agentsquid --python "$python" "${release_args[@]}" "$spec" ||
  fail "uv installation failed. Check the error above, disk space, permissions and CA certificates."
[[ -x "$installed" && "$cli" -ef "$installed" ]] ||
  fail "Check the uv tool shortcut at $cli. Expected $installed."
if [[ "$(PATH="$original_path" command -v agentsquid || true)" != "$cli" ]]; then
  printf 'For future shells, put %q first on PATH.\n' "$bin"
fi
# A running server would restart with its old Python, even after pipx migration.
if [[ "$existing" == yes ]]; then
  echo "[3/3] Restarting AgentSquid..."
  "$cli" stop || fail "Could not stop AgentSquid. Check $HOME/.squid/logs/boot.log."
else
  echo "[3/3] Starting AgentSquid..."
fi
"$cli" start || {
  echo "Could not confirm startup. Check $HOME/.squid/logs/boot.log." >&2
  # The EXIT trap may restore a legacy shortcut. Diagnose the new tool directly.
  printf 'Check with %q status. If stopped, retry with %q start.\n' "$installed" "$installed" >&2
  if [[ -n "$backup" ]]; then
    echo "Rerun the installer to finish switching the shortcut to uv." >&2
  fi
  exit 1
}
ready=yes
echo "Commands: agentsquid status | start | stop | restart"
echo "Config: $HOME/.squid/squid.yaml"
} </dev/null
