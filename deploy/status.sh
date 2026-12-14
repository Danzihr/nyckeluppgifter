#!/bin/bash
# Skriver läget för HTTPS och e-post på installationssidan (http://serverns-ip), så att fel syns utan inloggning på servern.
# En rad skrivs bara när läget har ändrats. Raderna får aldrig innehålla nycklar, lösenord eller e-postadresser.
set -uo pipefail
S=/var/www/setup/steg.txt
source /etc/nyckeluppgifter/install.conf 2>/dev/null || exit 0
clean() { tr -d '\n\r<>&' | sed -E 's/[^[:space:]]+@[^[:space:]]+/(adress)/g' | cut -c1-250; }
say() {  # say <ämne> <text>: skriv bara om senaste raden för ämnet skiljer sig
  local last; last=$(grep -E "^[0-9]{2}:[0-9]{2} $1: " "$S" 2>/dev/null | tail -n 1 | cut -c7-)
  [ "$last" = "$1: $2" ] || echo "$(date +%H:%M) $1: $2" >> "$S"
}

# HTTPS: fungerar adressen med ett riktigt certifikat?
if curl -sf -o /dev/null --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health"; then
  say HTTPS "fungerar"
else
  err=$(journalctl -u caddy --since "-30min" --no-pager -o cat 2>/dev/null | grep '"level":"error"' | tail -n 1 |
        python3 -c 'import json,sys
l=sys.stdin.read().strip()
try: print(json.loads(l).get("error",""))
except Exception: print("")' 2>/dev/null)
  # Ta bort Actalis-uppgifterna ifall de skulle stå i felet.
  for v in $(grep -E '^\s*(key_id|mac_key) ' /etc/caddy/Caddyfile 2>/dev/null | awk '{print $2}'); do err=${err//$v/(dold)}; done
  say HTTPS "inte klart än. $(printf '%s' "${err:-inget fel från certifikatet ännu}" | clean)"
fi

# E-post: har inbjudningarna gått iväg?
if [ -f /var/lib/nyckeluppgifter/inbjudningar-saknas ]; then
  say E-post "$(clean < /var/lib/nyckeluppgifter/inbjudningar-saknas)"
elif [ -f /var/lib/nyckeluppgifter/inbjudningar-skickade ]; then
  say E-post "inbjudningarna är skickade"
fi
exit 0
