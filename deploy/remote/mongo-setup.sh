#!/usr/bin/env bash
#
# One-time (idempotent) MongoDB setup for the PrintFast CMS, run ON the VPS.
#
# MongoDB runs as the `pf-mongo` container on the private `pf-net` Docker
# network. Apps on that network reach it as `pf-mongo:27017`; the host port is
# bound to loopback only, so it is reachable from the box itself (and over an
# SSH tunnel) but never from the internet.
#
#   ssh root@VPS 'MONGO_ROOT_PASSWORD=… CMS_DB_PASSWORD=… bash -s' < deploy/remote/mongo-setup.sh
#
# The root credentials are kept in /root/.pf-mongo.env (mode 600) so later
# maintenance never needs them re-typed. The app user only gets readWrite on
# the `printfast_cms` database.

set -euo pipefail

NETWORK="pf-net"
CONTAINER="pf-mongo"
VOLUME="pf-mongo-data"
IMAGE="mongo:7"
CREDS_FILE="/root/.pf-mongo.env"
DB_NAME="${CMS_DB_NAME:-printfast_cms}"
DB_USER="${CMS_DB_USER:-printfast_cms}"

if [[ -f "$CREDS_FILE" ]]; then
  # shellcheck disable=SC1090
  . "$CREDS_FILE"
fi

: "${MONGO_ROOT_PASSWORD:?MONGO_ROOT_PASSWORD is required on first run}"
: "${CMS_DB_PASSWORD:?CMS_DB_PASSWORD is required on first run}"
MONGO_ROOT_USER="${MONGO_ROOT_USER:-pfroot}"

docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
docker volume inspect "$VOLUME" >/dev/null 2>&1 || docker volume create "$VOLUME" >/dev/null

if ! docker ps -a --format '{{.Names}}' | grep -Fxq "$CONTAINER"; then
  docker run -d \
    --name "$CONTAINER" \
    --restart unless-stopped \
    --network "$NETWORK" \
    -p 127.0.0.1:27017:27017 \
    -v "$VOLUME:/data/db" \
    -e MONGO_INITDB_ROOT_USERNAME="$MONGO_ROOT_USER" \
    -e MONGO_INITDB_ROOT_PASSWORD="$MONGO_ROOT_PASSWORD" \
    "$IMAGE" --wiredTigerCacheSizeGB 1 >/dev/null
  echo "started ${CONTAINER}"
else
  docker start "$CONTAINER" >/dev/null 2>&1 || true
  echo "${CONTAINER} already exists"
fi

printf 'waiting for mongod'
for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" mongosh --quiet -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" \
       --authenticationDatabase admin --eval 'db.runCommand({ping:1}).ok' 2>/dev/null | grep -q 1; then
    break
  fi
  printf '.'
  sleep 2
done
printf '\n'

docker exec -i "$CONTAINER" mongosh --quiet -u "$MONGO_ROOT_USER" -p "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin <<JS
const d = db.getSiblingDB('${DB_NAME}');
if (d.getUser('${DB_USER}')) {
  d.updateUser('${DB_USER}', { pwd: '${CMS_DB_PASSWORD}', roles: [{ role: 'readWrite', db: '${DB_NAME}' }] });
  print('updated user ${DB_USER}');
} else {
  d.createUser({ user: '${DB_USER}', pwd: '${CMS_DB_PASSWORD}', roles: [{ role: 'readWrite', db: '${DB_NAME}' }] });
  print('created user ${DB_USER}');
}
JS

umask 077
cat > "$CREDS_FILE" <<ENV
MONGO_ROOT_USER='${MONGO_ROOT_USER}'
MONGO_ROOT_PASSWORD='${MONGO_ROOT_PASSWORD}'
CMS_DB_PASSWORD='${CMS_DB_PASSWORD}'
ENV

echo "MongoDB ready: mongodb://${DB_USER}:***@${CONTAINER}:27017/${DB_NAME}?authSource=${DB_NAME}"
