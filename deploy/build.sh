#!/bin/bash
# Installerar beroenden och bygger appen. Körs som användaren nu.
set -euo pipefail
export PATH=/opt/node/bin:$PATH
cd "$(dirname "$0")/.."
(cd server && npm ci --no-audit --no-fund)
(cd web && npm ci --no-audit --no-fund && npm run build)
