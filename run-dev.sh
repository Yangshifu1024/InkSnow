#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
export DOTNET_ROOT="${DOTNET_ROOT:-/usr/local/share/dotnet}"
export PATH="$DOTNET_ROOT:$PATH"

echo "[InkSnow] Starting .NET 10 authoritative server (HTTP :3001, UDP :7777)..."
ASPNETCORE_URLS="http://127.0.0.1:3001" \
UDP_PORT=7777 \
DATABASE_PROVIDER=Sqlite \
DATABASE_PATH="$ROOT/data/inksnow.db" \
dotnet run --project "$ROOT/src/InkSnow.Server" --no-launch-profile &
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
