set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname logistics --set=secret="$LOGISTICS_DB_PASSWORD" <<'SQL'
CREATE ROLE logistics LOGIN PASSWORD :'secret';
GRANT CREATE, USAGE ON SCHEMA public TO logistics;
SQL
