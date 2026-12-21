#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
if [[ -z "${DOTNET_ROOT:-}" && -d /usr/local/share/dotnet ]]; then
  export DOTNET_ROOT=/usr/local/share/dotnet
fi
if [[ -n "${DOTNET_ROOT:-}" ]]; then
  export PATH="$DOTNET_ROOT:$PATH"
fi

echo "[InkSnow] Building solution (Debug) to keep Server & Godot Client in sync..."
dotnet build "$ROOT/InkSnow.sln" -c Debug --nologo

echo "[InkSnow] Starting .NET 10 authoritative server (HTTP :3001, UDP :7777)..."
ASPNETCORE_URLS="http://127.0.0.1:3001" \
UDP_PORT=7777 \
DATABASE_PROVIDER=Sqlite \
DATABASE_PATH="$ROOT/data/inksnow.db" \
dotnet run --project "$ROOT/src/InkSnow.Server" --no-build --no-launch-profile &
SERVER_PID=$!

cleanup() {
  echo "[InkSnow] Stopping server (PID $SERVER_PID)..."
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3001/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done

echo "[InkSnow] Launching Godot 4.8 client..."
godot-mono --path "$ROOT/src/InkSnow.Client"
