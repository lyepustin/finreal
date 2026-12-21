#!/usr/bin/env bash
# Stop the app so Vite does not fight it for the 1GB RAM, then rebuild and start.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "Stopping finreal..."
sudo systemctl daemon-reload
sudo systemctl stop finreal.service || true
sleep 2
free -m || true

export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=512}"
export UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-1}"

echo "Building (heap ${NODE_OPTIONS})..."
nice -n 19 pnpm run build

echo "Starting finreal..."
sudo systemctl daemon-reload
sudo systemctl start finreal.service
sudo systemctl is-active finreal.service
echo "Deploy done."
