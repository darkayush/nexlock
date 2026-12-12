#!/bin/sh
# Container start (see Dockerfile). Checks the required settings, applies
# database migrations, then starts the server.
set -e

# Report which settings this container actually received. Only names and
# lengths are printed: values (secrets, the database password) never are.
echo "NexLock startup check (values are never printed):"
missing=0
for name in DATABASE_URL FRONTEND_URL JWT_SECRET REFRESH_JWT_SECRET COOKIE_SECRET TRUST_PROXY PORT; do
  eval "value=\${$name-__unset__}"
  if [ "$value" = "__unset__" ]; then
    echo "  $name: MISSING"
    missing=1
  elif [ -z "$value" ]; then
    echo "  $name: EMPTY"
    missing=1
  else
    echo "  $name: set (${#value} characters)"
  fi
done

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is missing or empty. On Railway: open this service -> Variables,"
  echo "add DATABASE_URL = \${{Postgres.DATABASE_URL}} (pick it from the list), then click Deploy."
  exit 1
fi
[ "$missing" = 1 ] && echo "Warning: some settings above are missing; the server will say which are required."

npx prisma migrate deploy
# exec: the server replaces this shell, so it receives stop signals directly
exec node dist/server.js
