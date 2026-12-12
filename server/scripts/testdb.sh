#!/bin/bash
# Skapar en ren testdatabas lokalt. Bara för utveckling och tester, aldrig riktiga data.
set -e
export PGPASSWORD=devpass
P="psql -q -h localhost -p 5433 -U postgres -v ON_ERROR_STOP=1"
$P -c "drop database if exists nu_test" -c "drop role if exists nu_owner" -c "drop role if exists nu_app" -c "drop role if exists nu_auth" 2>/dev/null || true
$P -v owner_pw=ownerdev -v app_pw=appdev -v auth_pw=authdev -f "$(dirname $0)/../sql/000_roles.sql"
$P -c "create database nu_test owner nu_owner"
$P -d nu_test -c "revoke all on schema public from public; grant usage on schema public to nu_app, nu_auth"
for f in "$(dirname $0)"/../sql/0[0-9][1-9]_*.sql; do PGPASSWORD=ownerdev psql -q -h localhost -p 5433 -U nu_owner -d nu_test -v ON_ERROR_STOP=1 -f "$f"; done
echo "testdatabas klar"
