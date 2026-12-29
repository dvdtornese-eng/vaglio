#!/bin/sh
# Vaglio da solo, sul proprio computer: compila e serve su http://127.0.0.1:8787 (dati in ~/.vaglio).
set -e
cd "$(dirname "$0")/.."
command -v php >/dev/null || { echo "Serve PHP 8.1 o successivo (su Mac: brew install php)"; exit 1; }
[ -d node_modules ] || npm ci
npm run build
exec env VAGLIO_AUTONOMO=1 PHP_CLI_SERVER_WORKERS=4 php -S "127.0.0.1:${PORTA:-8787}" -t dist dev/router.php
