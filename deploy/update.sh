#!/bin/bash
# Körs var femte minut. Om det finns en ny version på GitHub (grenen main) installeras den.
# Om appen inte svarar efter uppdateringen går servern tillbaka till förra versionen.
set -euo pipefail
R=/opt/nyckeluppgifter/repo
cd "$R"
# Inbjudningar som inte kunde skickas vid installationen (t.ex. om e-posten inte var klar) skickas nu.
if [ -f /var/lib/nyckeluppgifter/inbjudningar-saknas ]; then
  source /etc/nyckeluppgifter/owner.env; source /etc/nyckeluppgifter/install.conf
  sudo -u nu env OWNER_DATABASE_URL="$OWNER_DATABASE_URL" PILOT_OWNER_EMAIL="$OWNER_EMAIL" bash -c \
    'set -a; source /etc/nyckeluppgifter/app.env; set +a; cd /opt/nyckeluppgifter/repo/server && /opt/node/bin/npx tsx scripts/pilot-seed.ts' || true
  # Visa läget på installationssidan (http://serverns-ip), bara en rad och bara när den ändras.
  if [ -f /var/lib/nyckeluppgifter/inbjudningar-saknas ]; then msg="E-post: $(head -c 250 /var/lib/nyckeluppgifter/inbjudningar-saknas | tr -d '\n<>&')"
  else msg="E-post: inbjudningarna är skickade"; fi
  if [ "$(tail -n 1 /var/www/setup/steg.txt 2>/dev/null | cut -c7-)" != "$msg" ]; then echo "$(date +%H:%M) $msg" >> /var/www/setup/steg.txt; fi
fi
sudo -u nu git fetch -q origin main
old=$(git rev-parse HEAD); new=$(git rev-parse origin/main)
[ "$old" = "$new" ] && exit 0
echo "uppdaterar $old -> $new"
healthy() { for i in $(seq 1 30); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && return 0; sleep 2; done; return 1; }
deploy() {
  sudo -u nu git reset -q --hard "$1"
  sudo -u nu "$R/deploy/build.sh"
  "$R/deploy/migrate.sh"
  install -m 644 "$R"/deploy/systemd/* /etc/systemd/system/ && systemctl daemon-reload
  systemctl restart nyckeluppgifter
}
if deploy "$new" && healthy; then echo "version $new körs"; exit 0; fi
echo "FEL: ny version svarar inte, går tillbaka till $old"
deploy "$old"; healthy
exit 1
