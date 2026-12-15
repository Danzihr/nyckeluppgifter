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
    'export PATH=/opt/node/bin:$PATH; set -a; source /etc/nyckeluppgifter/app.env; set +a; cd /opt/nyckeluppgifter/repo/server && node --import tsx scripts/pilot-seed.ts' || true
fi
# Visa läget för HTTPS och e-post på installationssidan.
"$R/deploy/status.sh" || true
# Repot ägs av användaren nu, så git körs som nu (annars vägrar git: "dubious ownership").
G="sudo -u nu git"
$G fetch -q origin main
old=$($G rev-parse HEAD); new=$($G rev-parse origin/main)
[ "$old" = "$new" ] && exit 0
echo "uppdaterar $old -> $new"
healthy() { for i in $(seq 1 30); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && return 0; sleep 2; done; return 1; }
deploy() {
  $G reset -q --hard "$1"
  sudo -u nu "$R/deploy/build.sh"
  "$R/deploy/migrate.sh"
  install -m 644 "$R"/deploy/systemd/* /etc/systemd/system/ && systemctl daemon-reload
  systemctl restart nyckeluppgifter
}
if deploy "$new" && healthy; then echo "version $new körs"; exit 0; fi
echo "FEL: ny version svarar inte, går tillbaka till $old"
deploy "$old"; healthy
exit 1
