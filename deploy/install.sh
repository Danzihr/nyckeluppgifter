#!/bin/bash
# Steg 2 av installationen. Körs automatiskt av cloud-config (steg 1) när koden har hämtats från GitHub.
# Kan köras igen utan att något skrivs över: hemligheter och data som redan finns behålls.
set -euo pipefail
R=/opt/nyckeluppgifter/repo; E=/etc/nyckeluppgifter
source "$E/install.conf"   # DOMAIN, OWNER_EMAIL, GATE_PASSWORD, ACTALIS_KID, ACTALIS_HMAC, MAIL_FROM och antingen SCW_PROJECT_ID + SCW_SECRET_KEY (Scaleway) eller SMTP_PASS (+ SMTP_HOST)
step() { echo "$(date +%H:%M) $*" | tee -a /var/www/setup/steg.txt; }
fail() { step "FEL: $*"; exit 1; }
# Kontrolleras bara första gången. Efteråt är hemligheterna flyttade till app.env.
if [ ! -f "$E/app.env" ]; then
[[ "$OWNER_EMAIL" =~ ^[^@+[:space:]]+@[^@[:space:]]+\.[a-z]+$ ]] || fail "OWNER_EMAIL ser inte ut som en e-postadress (utan +)"
[[ "$GATE_PASSWORD" =~ ^[A-Za-z0-9-]{10,}$ ]] || fail "Testlösenordet ska ha minst 10 tecken och bara bokstäver a-z, siffror och bindestreck"
if [ -n "${SCW_SECRET_KEY:-}" ]; then
  [[ "$SCW_PROJECT_ID" =~ ^[0-9a-f-]{36}$ ]] || fail "SCW_PROJECT_ID ser inte rätt ut"
  [[ "$SCW_SECRET_KEY" =~ ^[0-9a-f-]{36}$ ]] || fail "SCW_SECRET_KEY ser inte rätt ut"
  MAIL_ENV="MAIL_MODE=scaleway
SCW_PROJECT_ID=$SCW_PROJECT_ID
SCW_SECRET_KEY=$SCW_SECRET_KEY"
else
  [[ "${SMTP_PASS:-}" =~ ^[A-Za-z0-9-]{16,}$ ]] || fail "E-post saknas: fyll i SCW_PROJECT_ID och SCW_SECRET_KEY från Scaleway"
  MAIL_ENV="MAIL_MODE=smtp
SMTP_HOST=${SMTP_HOST:-mailcluster.loopia.se}
SMTP_PORT=465
SMTP_USER=$MAIL_FROM
SMTP_PASS=$SMTP_PASS"
fi
fi
rnd() { openssl rand -base64 32 | tr -d '/+=' | cut -c1-32; }

step "Installerar Node.js"
NODE=v22.24.0; NSUM=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2
if [ "$(/opt/node/bin/node -v 2>/dev/null)" != "$NODE" ]; then
  curl -fsSL "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz" -o /tmp/node.tar.xz
  echo "$NSUM  /tmp/node.tar.xz" | sha256sum --check --quiet
  rm -rf /opt/node && mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 && rm /tmp/node.tar.xz
fi

step "Skapar hemliga nycklar (bara på servern)"
umask 077
if [ ! -f "$E/owner.env" ]; then
  cat > "$E/owner.env" <<X
NU_OWNER_PW=$(rnd)
NU_APP_PW=$(rnd)
NU_AUTH_PW=$(rnd)
X
  source "$E/owner.env"
  echo "OWNER_DATABASE_URL=postgres://nu_owner:$NU_OWNER_PW@127.0.0.1:5432/nyckeluppgifter" >> "$E/owner.env"
fi
source "$E/owner.env"
mkdir -p /var/lib/nyckeluppgifter /var/backups/nyckeluppgifter
if [ ! -f "$E/app.env" ]; then
  DATA_KEY=$(openssl rand -base64 32)
  cat > "$E/app.env" <<X
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
PUBLIC_URL=https://$DOMAIN
DATABASE_URL_APP=postgres://nu_app:$NU_APP_PW@127.0.0.1:5432/nyckeluppgifter
DATABASE_URL_AUTH=postgres://nu_auth:$NU_AUTH_PW@127.0.0.1:5432/nyckeluppgifter
DATA_KEY=$DATA_KEY
MAIL_FROM=$MAIL_FROM
$MAIL_ENV
PILOT_GATE_PASSWORD=$GATE_PASSWORD
KEYS_TO_SAVE_FILE=/var/lib/nyckeluppgifter/spara-nycklar.txt
X
  # Backupnyckel: den publika delen stannar på servern, den hemliga visas en gång för ägaren och raderas sedan.
  age-keygen -o "$E/backup-hemlig.txt" 2>/dev/null
  cat > "$E/backup.env" <<X
BACKUP_DATABASE_URL=$OWNER_DATABASE_URL
BACKUP_AGE_RECIPIENT=$(age-keygen -y "$E/backup-hemlig.txt")
BACKUP_DIR=/var/backups/nyckeluppgifter
BACKUP_KEEP_DAYS=14
X
fi
chown root:nu "$E/app.env"; chmod 640 "$E/app.env"
chown nu:nu /var/lib/nyckeluppgifter

step "Sätter upp databasen"
systemctl enable --now postgresql
"$R/deploy/migrate.sh"

step "Bygger appen"
sudo -u nu "$R/deploy/build.sh"

step "Startar appen"
install -m 644 "$R"/deploy/systemd/* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now nyckeluppgifter
for i in $(seq 1 30); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && break; sleep 2; done
curl -sf http://127.0.0.1:3000/api/health >/dev/null || { step "FEL: appen startar inte"; exit 1; }

step "Lägger in testdata"
sudo -u nu env OWNER_DATABASE_URL="$OWNER_DATABASE_URL" PILOT_OWNER_EMAIL="$OWNER_EMAIL" bash -c \
  'export PATH=/opt/node/bin:$PATH; set -a; source /etc/nyckeluppgifter/app.env; set +a; cd /opt/nyckeluppgifter/repo/server && node --import tsx scripts/pilot-seed.ts' || {
  # Försöks igen var femte minut av uppdateraren. Felet visas på den här sidan.
  [ -f /var/lib/nyckeluppgifter/inbjudningar-saknas ] || { echo "testdata kunde inte läggas in, försöker igen" > /var/lib/nyckeluppgifter/inbjudningar-saknas; chown nu:nu /var/lib/nyckeluppgifter/inbjudningar-saknas; }
  step "OBS: inbjudningarna gick inte iväg än. Servern försöker igen var 5:e minut."; }

step "Testar backup och återställning"
if [ -f "$E/backup-hemlig.txt" ]; then
  set -a; source "$E/backup.env"; set +a
  T=$(mktemp -d); chown postgres "$T"; cp "$E/backup-hemlig.txt" "$T/k"; chown postgres "$T/k"
  if sudo -u postgres env BACKUP_DATABASE_URL="$BACKUP_DATABASE_URL" BACKUP_AGE_RECIPIENT="$BACKUP_AGE_RECIPIENT" BACKUP_DIR="$T/out" \
       ADMIN_DATABASE_URL="postgresql:///postgres" "$R/server/scripts/restore-test.sh" "$T/k" > "$T/res.txt" 2>&1; then
    RESULT="OK $(date +%F): $(grep 'ÅTERSTÄLLNINGSTEST' "$T/res.txt")"
  else RESULT="MISSLYCKADES $(date +%F), se /var/log/nyckeluppgifter-install.log"; cat "$T/res.txt"; fi
  rm -rf "$T"
  cat > /var/lib/nyckeluppgifter/spara-nycklar.txt <<X
Nyckeluppgifter $DOMAIN, skapad $(date +%F)

Backupnyckel (låser upp backuperna):
$(grep AGE-SECRET-KEY "$E/backup-hemlig.txt")

DATA_KEY (låser upp underskrifter och tvåfaktor i databasen):
$(grep ^DATA_KEY= "$E/app.env" | cut -d= -f2-)

Återställningstest: $RESULT
X
  chown nu:nu /var/lib/nyckeluppgifter/spara-nycklar.txt; chmod 600 /var/lib/nyckeluppgifter/spara-nycklar.txt
  shred -u "$E/backup-hemlig.txt"
  step "Återställningstest: ${RESULT%%:*}"
fi
systemctl enable --now nu-backup.timer nu-update.timer

if [ "$ACTALIS_HMAC" != "(flyttad)" ]; then
step "Slår på HTTPS för $DOMAIN"
KID=$ACTALIS_KID; HMAC=$(printf '%s' "$ACTALIS_HMAC" | tr '+/' '-_' | tr -d '=')
cat > /etc/caddy/Caddyfile <<X
{
	acme_ca https://acme-api.actalis.com/acme/directory
	acme_eab {
		key_id $KID
		mac_key $HMAC
	}
	email $OWNER_EMAIL
	# RSA fungerar hos alla certifikatutfärdare.
	key_type rsa2048
}
$DOMAIN {
	encode gzip
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:3000
}
# Installationssidan på serverns IP-adress (visar bara förloppet, inga hemligheter)
:80 {
	root * /var/www/setup
	file_server
}
X
chmod 640 /etc/caddy/Caddyfile; chown root:caddy /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy
fi

step "Rensar"
rm -f /var/lib/cloud/instance/user-data.txt* /var/lib/cloud/instance/cloud-config.txt 2>/dev/null || true
sed -i -E 's/^(GATE_PASSWORD|ACTALIS_HMAC|SMTP_PASS|SCW_SECRET_KEY)=.*/\1=(flyttad)/' "$E/install.conf"
# Vänta upp till 4 minuter på certifikatet och visa läget för HTTPS och e-post.
for i in $(seq 1 24); do curl -sf -o /dev/null --max-time 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" && break; sleep 10; done
"$R/deploy/status.sh" || true
step "KLAR. Öppna https://$DOMAIN (se raderna HTTPS och E-post ovan)"
