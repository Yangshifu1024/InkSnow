#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export DOTNET_ROOT="${DOTNET_ROOT:-/usr/local/share/dotnet}"
export PATH="$DOTNET_ROOT:$PATH"

if [[ -f "$ROOT/tools/luban/Luban.dll" ]]; then
  echo "[luban] Running official Luban CLI..."
  dotnet "$ROOT/tools/luban/Luban.dll" \
    -t all \
    -c cs-simple-json \
    -d json \
    --conf "$ROOT/data/luban/luban.conf" \
    -x outputCodeDir="$ROOT/src/InkSnow.Shared/Generated/Tables" \
    -x outputDataDir="$ROOT/data/compiled/tables"
else
  echo "[luban] Generating strongly-typed C# table facades from data/luban/Defines/inksnow.xml via InkSnow.Tools..."
  dotnet run --project "$ROOT/tools/InkSnow.Tools" -- gen-tables
fi
