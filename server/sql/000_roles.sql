-- Körs en gång av databasens administratör. Lösenorden skickas in som variabler, aldrig i git.
-- psql -v owner_pw=... -v app_pw=... -v auth_pw=... -f 000_roles.sql
create role nu_owner login password :'owner_pw';
create role nu_app login password :'app_pw' nobypassrls;
create role nu_auth login password :'auth_pw' nobypassrls;
