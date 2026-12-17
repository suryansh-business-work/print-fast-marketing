#!/usr/bin/env bash
#
# pf-domain-sync: host agent for custom domains added in the PrintFast CMS
# (Settings → Domains & DNS). Installed by provision.sh as
# /usr/local/bin/pf-domain-sync and run every minute by pf-domain-sync.timer.
#
# Each run:
#   1. GET  <CMS>/api/cms/domains/sync/plan   (header X-PF-Sync-Token)
#   2. Nginx: one vhost per custom domain, /etc/nginx/sites-available/pf-custom-<host>.conf
#      (serve: includes the website's routing snippet; redirect: 301). Only files
#      whose desired content changed are rewritten; vhosts no longer planned are
#      removed with their certificate. Backups first, `nginx -t`, restore on failure.
#   3. TLS: certbot --nginx for every planned host whose A record points here and
#      that has no certificate yet (at most every 10 minutes per host).
#   4. SSL renewal: renew_before_expiry from the CMS is written into every
#      /etc/letsencrypt/renewal/*.conf; a full `certbot renew` pass runs every
#      checkEveryDays (CMS setting, default 3) or when "Check now" is pressed;
#      "Renew now" force-renews one certificate; any certificate with
#      forceRenewDays (5) or fewer days left is force-renewed immediately.
#      certbot.timer stays enabled as the safety net.
#   5. POST <CMS>/api/cms/domains/sync/report with per-domain status and every
#      certificate's expiry (collected at most hourly, and after any change).
#
# It never touches vhosts other than pf-custom-*, and certificates other than
# pf-custom-* except through `certbot renew`.
#
# Environment (defaults in brackets; systemd reads /etc/pf/domain-sync.env):
#   PF_CMS_URL      [http://127.0.0.1:9004]
#   PF_TOKEN_FILE   [/etc/pf/domain-sync.token]
#   PF_STATE_DIR    [/var/lib/pf-domain-sync]
#   PF_NGINX_DIR    [/etc/nginx]
#   PF_LE_DIR       [/etc/letsencrypt]
#   PF_ETC_DIR      [/etc/pf]          certbot-email, server-ipv4
#   DRY_RUN=1       print nginx/systemctl/certbot actions instead of running them
#                   (files are still written under the directories above, so point
#                   them at a scratch tree). Test hooks, DRY_RUN only:
#                   PF_FAKE_DNS="host=ip host2=ip", PF_FAKE_CERTS=<file with
#                   `certbot certificates` output>, PF_FAKE_NGINX_T=fail.

set -euo pipefail
umask 022

VERSION="1.0.1"
PF_CMS_URL="${PF_CMS_URL:-http://127.0.0.1:9004}"
PF_TOKEN_FILE="${PF_TOKEN_FILE:-/etc/pf/domain-sync.token}"
PF_STATE_DIR="${PF_STATE_DIR:-/var/lib/pf-domain-sync}"
PF_NGINX_DIR="${PF_NGINX_DIR:-/etc/nginx}"
PF_LE_DIR="${PF_LE_DIR:-/etc/letsencrypt}"
PF_ETC_DIR="${PF_ETC_DIR:-/etc/pf}"
DRY_RUN="${DRY_RUN:-0}"

AVAIL="${PF_NGINX_DIR}/sites-available"
ENABLED="${PF_NGINX_DIR}/sites-enabled"
SNIPPETS="${PF_NGINX_DIR}/snippets"
HOSTS_DIR="${PF_STATE_DIR}/hosts"
CERTS_DIR="${PF_STATE_DIR}/certs"
RETRY_SECONDS=600          # DNS / certbot attempts per pending host
CERT_COLLECT_SECONDS=3600  # `certbot certificates` at most hourly unless something changed
FORCE_RETRY_SECONDS=21600  # automatic force-renewals of one certificate at most every 6 h

HOST_RX='^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
REDIRECT_RX='^https?://[A-Za-z0-9.-]+(:[0-9]{2,5})?(/[A-Za-z0-9._~/%+-]*)?$'
CERT_RX='^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$'

log()  { printf '[pf-domain-sync] %s\n' "$*"; }
warn() { printf '[pf-domain-sync] WARN %s\n' "$*" >&2; }
now()  { date +%s; }
iso()  { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }

# Side effects on the live system go through run(): printed under DRY_RUN.
run() {
  if [[ "$DRY_RUN" == 1 ]]; then
    printf '[dry-run] %s\n' "$*"
    return 0
  fi
  "$@"
}

mkdir -p "$HOSTS_DIR" "$CERTS_DIR" "${PF_STATE_DIR}/backup"
chmod 700 "$PF_STATE_DIR"

# Never two runs at once (a slow certbot can outlast the 1-minute timer).
if command -v flock >/dev/null 2>&1; then
  exec 9>"${PF_STATE_DIR}/.lock"
  if ! flock -n 9; then
    log "another run is in progress — skipping"
    exit 0
  fi
fi

for BIN in curl jq; do
  command -v "$BIN" >/dev/null 2>&1 || { warn "$BIN is not installed"; exit 1; }
done

TOKEN=""
[[ -r "$PF_TOKEN_FILE" ]] && TOKEN="$(tr -d '\r\n' < "$PF_TOKEN_FILE")"
if [[ -z "$TOKEN" ]]; then
  warn "no sync token at ${PF_TOKEN_FILE} — provision.sh creates it at the next deploy"
  exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
RESULTS="${WORK}/results.jsonl"
: > "$RESULTS"
ERRORS=()
NGINX_OK=true
CERTS_CHANGED=0
FORCED_DONE=()

add_result() { # host nginx ssl message
  jq -cn --arg host "$1" --arg nginx "$2" --arg ssl "$3" --arg message "$4" \
    '{host: $host, nginx: $nginx, ssl: $ssl, message: $message}' >> "$RESULTS"
}

# ---------------------------------------------------------------------------
# 1. Plan
# ---------------------------------------------------------------------------
PLAN_FILE="${PF_STATE_DIR}/plan.json"
PLAN_OK=0
if curl -fsS --max-time 20 -H "X-PF-Sync-Token: ${TOKEN}" "${PF_CMS_URL}/api/cms/domains/sync/plan" -o "${WORK}/plan.json" 2>"${WORK}/curl.err" \
   && jq -e '.domains | type == "array"' "${WORK}/plan.json" >/dev/null 2>&1; then
  cp -f "${WORK}/plan.json" "$PLAN_FILE"
  chmod 600 "$PLAN_FILE"
  PLAN_OK=1
else
  warn "could not fetch the plan from ${PF_CMS_URL}: $(head -c 300 "${WORK}/curl.err" 2>/dev/null)"
  ERRORS+=("Could not fetch the plan from the CMS; domain changes wait for the next run.")
fi

# Settings from the plan, or the last good plan when the CMS is restarting.
PLAN_SRC="${WORK}/plan.json"
[[ "$PLAN_OK" == 1 ]] || PLAN_SRC="$PLAN_FILE"
pj() { # jq filter, default
  local V=""
  [[ -f "$PLAN_SRC" ]] && V="$(jq -r "$1 // empty" "$PLAN_SRC" 2>/dev/null || true)"
  printf '%s' "${V:-$2}"
}
GENERATION="$(pj '.generation' 0)"
RENEW_WINDOW="$(pj '.renewWindowDays' 30)"
CHECK_EVERY="$(pj '.checkEveryDays' 3)"
FORCE_DAYS="$(pj '.forceRenewDays' 5)"
CHECK_REQUESTED="$(pj '.checkRequestedAt' '')"
SERVER_IP="$(pj '.serverIpv4' '')"
[[ -z "$SERVER_IP" && -r "${PF_ETC_DIR}/server-ipv4" ]] && SERVER_IP="$(tr -d '\r\n ' < "${PF_ETC_DIR}/server-ipv4")"
[[ "$RENEW_WINDOW" =~ ^[0-9]+$ ]] && (( RENEW_WINDOW >= 5 && RENEW_WINDOW <= 60 )) || RENEW_WINDOW=30
[[ "$CHECK_EVERY" =~ ^[0-9]+$ ]] && (( CHECK_EVERY >= 1 && CHECK_EVERY <= 7 )) || CHECK_EVERY=3
[[ "$FORCE_DAYS" =~ ^[0-9]+$ ]] && (( FORCE_DAYS >= 1 && FORCE_DAYS <= 30 )) || FORCE_DAYS=5
[[ "$GENERATION" =~ ^[0-9]+$ ]] || GENERATION=0

CERTBOT_ID_ARGS=(--register-unsafely-without-email)
if [[ -s "${PF_ETC_DIR}/certbot-email" ]]; then
  CERTBOT_ID_ARGS=(-m "$(tr -d '\r\n ' < "${PF_ETC_DIR}/certbot-email")")
fi

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
nginx_test() { # prints nginx -t output on failure
  if [[ "$DRY_RUN" == 1 ]]; then
    printf '[dry-run] nginx -t\n'
    [[ "${PF_FAKE_NGINX_T:-}" == fail ]] && { echo "nginx: [emerg] simulated failure"; return 1; }
    return 0
  fi
  local OUT
  if OUT="$(nginx -t 2>&1)"; then return 0; fi
  printf '%s\n' "$OUT" | tail -n 5
  return 1
}

resolve_v4() { # host -> IPv4 addresses, one per line
  if [[ "$DRY_RUN" == 1 && -n "${PF_FAKE_DNS:-}" ]]; then
    local PAIR
    for PAIR in $PF_FAKE_DNS; do
      [[ "${PAIR%%=*}" == "$1" ]] && printf '%s\n' "${PAIR#*=}"
    done
    return 0
  fi
  getent ahostsv4 "$1" 2>/dev/null | awk '{print $1}' | sort -u || true
}

DNS_MSG=""
points_here() {
  local IPS
  IPS="$(resolve_v4 "$1")"
  if [[ -z "$SERVER_IP" ]]; then
    DNS_MSG="The server IP is unknown (set CMS_SERVER_IPV4)."
    return 1
  fi
  if [[ -z "$IPS" ]]; then
    DNS_MSG="No A record yet: add A $1 → ${SERVER_IP} at the DNS host."
    return 1
  fi
  if ! printf '%s\n' "$IPS" | grep -Fxq "$SERVER_IP"; then
    DNS_MSG="The A record points to ${IPS//$'\n'/, }, not ${SERVER_IP}."
    return 1
  fi
  if [[ "$(printf '%s\n' "$IPS" | wc -l)" -gt 1 ]]; then
    DNS_MSG="Several A records (${IPS//$'\n'/, }): remove the ones that are not ${SERVER_IP}."
    return 1
  fi
  DNS_MSG=""
  return 0
}

# Every server_name token of a vhost file (comments stripped).
server_names_in() {
  sed 's/#.*//' "$1" 2>/dev/null | tr '\n\t' '  ' | grep -oE 'server_name[[:space:]]+[^;]*' \
    | sed 's/^server_name[[:space:]]*//' | tr ' ' '\n' | grep -v '^$' || true
}

claimed_elsewhere() { # host -> prints the file of another vhost that claims it
  local F
  for F in "${ENABLED}"/* "${PF_NGINX_DIR}"/conf.d/*.conf; do
    [[ -e "$F" ]] || continue
    case "$(basename "$F")" in pf-custom-*) continue ;; esac
    if server_names_in "$F" | grep -Fxq "$1"; then
      printf '%s' "$F"
      return 0
    fi
  done
  return 1
}

render_vhost() { # host app mode redirectTo
  local HOST="$1" APP="$2" MODE="$3" TO="$4"
  printf '# Managed by pf-domain-sync from the PrintFast CMS (Settings -> Domains & DNS).\n'
  printf '# Do not edit: it is rewritten when the domain changes in the CMS. Certbot adds TLS below.\n\n'
  printf 'server {\n    listen 80;\n    listen [::]:80;\n    server_name %s;\n\n    server_tokens off;\n\n' "$HOST"
  printf '    access_log /var/log/nginx/pf-custom.access.log;\n    error_log  /var/log/nginx/pf-custom.error.log;\n\n'
  if [[ "$MODE" == redirect ]]; then
    printf '    location /.well-known/acme-challenge/ {\n        root /var/www/certbot;\n        default_type "text/plain";\n    }\n\n'
    printf '    location / {\n        return 301 %s$request_uri;\n    }\n' "$TO"
  else
    printf '    add_header X-Content-Type-Options "nosniff" always;\n'
    printf '    add_header X-Frame-Options "SAMEORIGIN" always;\n'
    printf '    add_header Referrer-Policy "strict-origin-when-cross-origin" always;\n\n'
    printf '    # %s: the routing snippet already contains the ACME challenge location.\n' "$APP"
    printf '    include %s/pf-%s.conf;\n' "$SNIPPETS" "$APP"
  fi
  printf '}\n'
}

host_state() { # host key -> value
  local F="${HOSTS_DIR}/$1.$2"
  [[ -f "$F" ]] && cat "$F" || true
}
set_host_state() { printf '%s' "$3" > "${HOSTS_DIR}/$1.$2"; }

cert_exists() { [[ -e "${PF_LE_DIR}/live/$1" || -e "${PF_LE_DIR}/renewal/$1.conf" ]]; }

# ---------------------------------------------------------------------------
# 2. Nginx
# ---------------------------------------------------------------------------
declare -A WANT=() REWRITTEN=() HOST_ERR=()
PLANNED=()

if [[ "$PLAN_OK" == 1 ]]; then
  mkdir -p "$AVAIL" "$ENABLED"
  BK="${PF_STATE_DIR}/backup/$(date +%Y%m%d-%H%M%S)-$$"
  WRITES=()
  REMOVES=()

  while IFS=$'\t' read -r HOST APP MODE TO; do
    [[ -z "$HOST" ]] && continue
    if ! [[ "$HOST" =~ $HOST_RX ]]; then
      warn "skipping invalid host '${HOST}'"
      continue
    fi
    PLANNED+=("$HOST")
    WANT["$HOST"]=1
    if [[ "$APP" != print-fast-main && "$APP" != print-fast-shop ]]; then
      HOST_ERR["$HOST"]="Unknown website '${APP}'."
      continue
    fi
    if [[ "$MODE" == redirect ]]; then
      if ! [[ "$TO" =~ $REDIRECT_RX ]]; then
        HOST_ERR["$HOST"]="Invalid redirect target."
        continue
      fi
    else
      MODE=serve
      TO=""
      if [[ ! -f "${SNIPPETS}/pf-${APP}.conf" ]]; then
        HOST_ERR["$HOST"]="${SNIPPETS}/pf-${APP}.conf is missing (it is installed by the deploy)."
        continue
      fi
    fi

    FILE="${AVAIL}/pf-custom-${HOST}.conf"
    LINK="${ENABLED}/pf-custom-${HOST}.conf"
    render_vhost "$HOST" "$APP" "$MODE" "$TO" > "${WORK}/${HOST}.conf"
    HASH="$(sha256sum "${WORK}/${HOST}.conf" | cut -d' ' -f1)"
    if [[ -f "$FILE" && -L "$LINK" && "$(host_state "$HOST" hash)" == "$HASH" ]]; then
      continue
    fi
    if [[ ! -f "$FILE" ]]; then
      if OTHER="$(claimed_elsewhere "$HOST")"; then
        HOST_ERR["$HOST"]="Another server config already answers for ${HOST} (${OTHER}); remove it there first."
        continue
      fi
    fi
    WRITES+=("${HOST}"$'\t'"${HASH}")
  done < <(jq -r '.domains[] | [(.host // "" | ascii_downcase), (.app // ""), (.mode // "serve"), (.redirectTo // "")] | @tsv' "${WORK}/plan.json")

  for FILE in "${AVAIL}"/pf-custom-*.conf; do
    [[ -e "$FILE" ]] || continue
    HOST="$(basename "$FILE" .conf)"
    HOST="${HOST#pf-custom-}"
    [[ "$HOST" =~ $HOST_RX ]] || continue
    [[ -n "${WANT[$HOST]:-}" ]] || REMOVES+=("$HOST")
  done

  if (( ${#WRITES[@]} + ${#REMOVES[@]} > 0 )); then
    BEFORE_OK=1
    PRE_OUT=""
    if ! PRE_OUT="$(nginx_test)"; then BEFORE_OK=0; fi
    if [[ "$BEFORE_OK" == 0 ]]; then
      NGINX_OK=false
      ERRORS+=("nginx -t already fails before any change, so nothing was changed: ${PRE_OUT}")
      for ENTRY in ${WRITES[@]+"${WRITES[@]}"}; do HOST_ERR["${ENTRY%%$'\t'*}"]="Waiting: the existing Nginx configuration is broken."; done
    else
      mkdir -p "$BK"
      for ENTRY in ${WRITES[@]+"${WRITES[@]}"}; do
        HOST="${ENTRY%%$'\t'*}"
        [[ -f "${AVAIL}/pf-custom-${HOST}.conf" ]] && cp -a "${AVAIL}/pf-custom-${HOST}.conf" "${BK}/"
        install -m 0644 "${WORK}/${HOST}.conf" "${AVAIL}/pf-custom-${HOST}.conf"
        ln -sfn "${AVAIL}/pf-custom-${HOST}.conf" "${ENABLED}/pf-custom-${HOST}.conf"
        log "wrote vhost for ${HOST}"
      done
      for HOST in ${REMOVES[@]+"${REMOVES[@]}"}; do
        cp -a "${AVAIL}/pf-custom-${HOST}.conf" "${BK}/"
        rm -f "${ENABLED}/pf-custom-${HOST}.conf" "${AVAIL}/pf-custom-${HOST}.conf"
        log "removed vhost for ${HOST}"
      done

      if TEST_OUT="$(nginx_test)"; then
        run systemctl reload nginx
        for ENTRY in ${WRITES[@]+"${WRITES[@]}"}; do
          HOST="${ENTRY%%$'\t'*}"
          set_host_state "$HOST" hash "${ENTRY#*$'\t'}"
          REWRITTEN["$HOST"]=1
        done
        for HOST in ${REMOVES[@]+"${REMOVES[@]}"}; do
          if cert_exists "pf-custom-${HOST}"; then
            run certbot delete --cert-name "pf-custom-${HOST}" --non-interactive >/dev/null 2>&1 \
              && log "deleted certificate pf-custom-${HOST}" || warn "could not delete certificate pf-custom-${HOST}"
            CERTS_CHANGED=1
          fi
          rm -f "${HOSTS_DIR}/${HOST}".*
        done
      else
        # Put everything back exactly as it was.
        NGINX_OK=false
        ERRORS+=("nginx -t rejected the new domain configuration; the previous one was restored: ${TEST_OUT}")
        for ENTRY in ${WRITES[@]+"${WRITES[@]}"}; do
          HOST="${ENTRY%%$'\t'*}"
          if [[ -f "${BK}/pf-custom-${HOST}.conf" ]]; then
            cp -a "${BK}/pf-custom-${HOST}.conf" "${AVAIL}/"
          else
            rm -f "${ENABLED}/pf-custom-${HOST}.conf" "${AVAIL}/pf-custom-${HOST}.conf"
          fi
          HOST_ERR["$HOST"]="Nginx rejected this domain's configuration (see the error above); nothing changed."
        done
        for HOST in ${REMOVES[@]+"${REMOVES[@]}"}; do
          cp -a "${BK}/pf-custom-${HOST}.conf" "${AVAIL}/"
          ln -sfn "${AVAIL}/pf-custom-${HOST}.conf" "${ENABLED}/pf-custom-${HOST}.conf"
        done
        nginx_test >/dev/null || warn "nginx -t still fails after restoring the backup in ${BK}"
      fi
    fi
    # Keep the newest 20 backups.
    # || true: with no backups yet ls fails, and pipefail would end the run before the report.
    { ls -1dt "${PF_STATE_DIR}"/backup/*/ 2>/dev/null | tail -n +21 | xargs -r rm -rf --; } || true
  fi
fi

# ---------------------------------------------------------------------------
# 3. Certificates for custom domains
# ---------------------------------------------------------------------------
NOW="$(now)"
for HOST in ${PLANNED[@]+"${PLANNED[@]}"}; do
  FILE="${AVAIL}/pf-custom-${HOST}.conf"
  if [[ -n "${HOST_ERR[$HOST]:-}" ]]; then
    add_result "$HOST" error none "${HOST_ERR[$HOST]}"
    continue
  fi
  if [[ ! -f "$FILE" ]]; then
    add_result "$HOST" pending none "Waiting for the Nginx configuration."
    continue
  fi
  CERT="pf-custom-${HOST}"
  if cert_exists "$CERT" && grep -q 'ssl_certificate' "$FILE"; then
    add_result "$HOST" ok active ""
    continue
  fi

  LAST_TRY="$(host_state "$HOST" tried)"
  if [[ -z "${REWRITTEN[$HOST]:-}" && -n "$LAST_TRY" ]] && (( NOW - LAST_TRY < RETRY_SECONDS )); then
    # Report the last outcome until the next attempt is due.
    LAST_SSL="$(host_state "$HOST" ssl)"
    add_result "$HOST" ok "${LAST_SSL:-none}" "$(host_state "$HOST" msg)"
    continue
  fi

  # A reinstall of an existing certificate needs no DNS; a new one does.
  if ! cert_exists "$CERT" && ! points_here "$HOST"; then
    set_host_state "$HOST" tried "$NOW"
    set_host_state "$HOST" ssl pending-dns
    set_host_state "$HOST" msg "$DNS_MSG"
    add_result "$HOST" ok pending-dns "$DNS_MSG"
    continue
  fi

  set_host_state "$HOST" tried "$NOW"
  log "certbot for ${HOST}"
  if run certbot --nginx --cert-name "$CERT" -d "$HOST" --non-interactive --agree-tos \
       --redirect --keep-until-expiring "${CERTBOT_ID_ARGS[@]}" >"${WORK}/certbot.out" 2>&1; then
    set_host_state "$HOST" ssl active
    set_host_state "$HOST" msg ""
    add_result "$HOST" ok active ""
    CERTS_CHANGED=1
  else
    MSG="certbot failed: $(grep -E 'Detail:|Error|error' "${WORK}/certbot.out" | tail -n 3 | tr '\n' ' ' | head -c 600)"
    set_host_state "$HOST" ssl error
    set_host_state "$HOST" msg "$MSG"
    add_result "$HOST" ok error "$MSG"
    warn "$MSG"
  fi
done

# ---------------------------------------------------------------------------
# 4. Renewal
# ---------------------------------------------------------------------------
# renew_before_expiry in every lineage (certbot.timer and our passes both honour it).
if [[ -d "${PF_LE_DIR}/renewal" ]]; then
  WANT_LINE="renew_before_expiry = ${RENEW_WINDOW} days"
  for CONF in "${PF_LE_DIR}"/renewal/*.conf; do
    [[ -f "$CONF" ]] || continue
    grep -Fxq "$WANT_LINE" "$CONF" && continue
    if grep -qE '^[[:space:]]*renew_before_expiry[[:space:]]*=' "$CONF"; then
      sed -i -E "s/^[[:space:]]*renew_before_expiry[[:space:]]*=.*/${WANT_LINE}/" "$CONF"
    else
      sed -i "1i ${WANT_LINE}" "$CONF"
    fi
    log "$(basename "$CONF" .conf): ${WANT_LINE}"
  done
fi

RENEWED=0

# "Renew now" from the admin.
while IFS= read -r NAME; do
  [[ -z "$NAME" ]] && continue
  [[ "$NAME" =~ $CERT_RX ]] || continue
  LAST="$(cat "${CERTS_DIR}/${NAME}.requested" 2>/dev/null || echo 0)"
  if (( NOW - LAST >= RETRY_SECONDS )); then
    printf '%s' "$NOW" > "${CERTS_DIR}/${NAME}.requested"
    if cert_exists "$NAME"; then
      log "renew now: ${NAME}"
      if run certbot renew --cert-name "$NAME" --force-renewal --no-random-sleep-on-renew --non-interactive >"${WORK}/renew.out" 2>&1; then
        RENEWED=1
      else
        ERRORS+=("Renewing ${NAME} failed: $(tail -n 3 "${WORK}/renew.out" | tr '\n' ' ' | head -c 600)")
      fi
    else
      ERRORS+=("Renew now: there is no certificate called ${NAME} on the server.")
    fi
  fi
  FORCED_DONE+=("$NAME")
done < <([[ "$PLAN_OK" == 1 ]] && jq -r '.forceRenew[]? // empty' "${WORK}/plan.json" || true)

# The scheduled full pass (every CHECK_EVERY days) or "Check now".
LAST_FULL="$(cat "${PF_STATE_DIR}/last-full-check" 2>/dev/null || echo 0)"
[[ "$LAST_FULL" =~ ^[0-9]+$ ]] || LAST_FULL=0
REQ_EPOCH=0
[[ -n "$CHECK_REQUESTED" ]] && REQ_EPOCH="$(date -u -d "$CHECK_REQUESTED" +%s 2>/dev/null || echo 0)"
FULL_OUTPUT="$(cat "${PF_STATE_DIR}/last-full-check.out" 2>/dev/null || true)"
if (( NOW - LAST_FULL >= CHECK_EVERY * 86400 )) || (( REQ_EPOCH > LAST_FULL )); then
  log "full certificate check (every ${CHECK_EVERY} days; renew window ${RENEW_WINDOW} days)"
  if run certbot renew --no-random-sleep-on-renew --non-interactive >"${WORK}/full.out" 2>&1; then :; else
    ERRORS+=("certbot renew reported a problem: $(tail -n 3 "${WORK}/full.out" | tr '\n' ' ' | head -c 600)")
  fi
  FULL_OUTPUT="$(tail -c 6000 "${WORK}/full.out")"
  printf '%s' "$FULL_OUTPUT" > "${PF_STATE_DIR}/last-full-check.out"
  printf '%s' "$NOW" > "${PF_STATE_DIR}/last-full-check"
  LAST_FULL="$NOW"
  RENEWED=1
fi

# ---------------------------------------------------------------------------
# Certificate inventory (cheap parse; hourly unless something changed)
# ---------------------------------------------------------------------------
CERT_JSON="${PF_STATE_DIR}/certificates.json"
collect_certs() {
  local OUT
  if [[ "$DRY_RUN" == 1 && -n "${PF_FAKE_CERTS:-}" ]]; then
    OUT="$(cat "$PF_FAKE_CERTS")"
  else
    OUT="$(certbot certificates 2>/dev/null || true)"
  fi
  printf '%s\n' "$OUT" | awk '
    /Certificate Name:/ { if (name != "") print name "\t" doms "\t" expiry; name=$3; doms=""; expiry="" }
    /Domains:/          { sub(/^[[:space:]]*Domains:[[:space:]]*/, ""); doms=$0 }
    /Expiry Date:/      { sub(/^[[:space:]]*Expiry Date:[[:space:]]*/, ""); sub(/[[:space:]]*\(.*$/, ""); expiry=$0 }
    END                 { if (name != "") print name "\t" doms "\t" expiry }
  ' | while IFS=$'\t' read -r NAME DOMS EXP; do
    local EPOCH DAYS
    EPOCH="$(date -u -d "$EXP" +%s 2>/dev/null || echo "")"
    if [[ -n "$EPOCH" ]]; then
      DAYS=$(( (EPOCH - $(now)) / 86400 ))
      jq -cn --arg n "$NAME" --arg d "$DOMS" --arg e "$(iso "$EPOCH")" --argjson days "$DAYS" \
        '{name: $n, domains: ($d | split(" ") | map(select(. != ""))), expiresAt: $e, daysLeft: $days, valid: ($days >= 0)}'
    else
      jq -cn --arg n "$NAME" --arg d "$DOMS" \
        '{name: $n, domains: ($d | split(" ") | map(select(. != ""))), expiresAt: null, daysLeft: null, valid: false}'
    fi
  done | jq -s '.' > "${CERT_JSON}.tmp"
  mv -f "${CERT_JSON}.tmp" "$CERT_JSON"
}

CERT_AGE=$(( NOW - $(stat -c %Y "$CERT_JSON" 2>/dev/null || echo 0) ))
if [[ ! -f "$CERT_JSON" ]] || (( CERT_AGE >= CERT_COLLECT_SECONDS )) || (( CERTS_CHANGED || RENEWED )); then
  collect_certs
fi

# Safety net: nothing reaches its last FORCE_DAYS days un-renewed.
FORCED_AUTO=0
while IFS=$'\t' read -r NAME DAYS; do
  [[ -z "$NAME" || ! "$NAME" =~ $CERT_RX ]] && continue
  LAST="$(cat "${CERTS_DIR}/${NAME}.forced" 2>/dev/null || echo 0)"
  (( NOW - LAST < FORCE_RETRY_SECONDS )) && continue
  printf '%s' "$NOW" > "${CERTS_DIR}/${NAME}.forced"
  log "${NAME} has ${DAYS} day(s) left — forcing renewal"
  if run certbot renew --cert-name "$NAME" --force-renewal --no-random-sleep-on-renew --non-interactive >"${WORK}/force.out" 2>&1; then
    FORCED_AUTO=1
  else
    ERRORS+=("${NAME} expires in ${DAYS} day(s) and could not be renewed: $(tail -n 3 "${WORK}/force.out" | tr '\n' ' ' | head -c 600)")
  fi
done < <(jq -r --argjson f "$FORCE_DAYS" '.[] | select(.daysLeft != null and .daysLeft <= $f) | [.name, (.daysLeft | tostring)] | @tsv' "$CERT_JSON" 2>/dev/null || true)

if (( RENEWED || FORCED_AUTO )); then
  # The deploy hook reloads after a real renewal; this covers anything else.
  if nginx_test >/dev/null; then run systemctl reload nginx; fi
  (( FORCED_AUTO )) && collect_certs
fi

# ---------------------------------------------------------------------------
# 5. Report
# ---------------------------------------------------------------------------
ERROR_TEXT=""
if (( ${#ERRORS[@]} > 0 )); then
  ERROR_TEXT="$(printf '%s\n' "${ERRORS[@]}" | head -c 3900)"
fi
LAST_FULL_ISO=""
(( LAST_FULL > 0 )) && LAST_FULL_ISO="$(iso "$LAST_FULL")"

jq -n \
  --argjson generation "$GENERATION" \
  --arg appliedAt "$(iso "$(now)")" \
  --arg version "$VERSION" \
  --argjson nginxOk "$NGINX_OK" \
  --arg error "$ERROR_TEXT" \
  --arg lastFull "$LAST_FULL_ISO" \
  --arg fullOut "$(printf '%s' "$FULL_OUTPUT" | tail -c 6000)" \
  --slurpfile results <(jq -s '.' "$RESULTS") \
  --slurpfile certs "$CERT_JSON" \
  --argjson forced "$(printf '%s\n' ${FORCED_DONE[@]+"${FORCED_DONE[@]}"} | jq -R 'select(. != "")' | jq -s '.')" \
  '{
    generation: $generation,
    appliedAt: $appliedAt,
    agentVersion: $version,
    nginxOk: $nginxOk,
    error: (if $error == "" then null else $error end),
    lastFullCheckAt: (if $lastFull == "" then null else $lastFull end),
    lastFullCheckOutput: $fullOut,
    forceRenewDone: $forced,
    results: $results[0],
    certificates: $certs[0]
  }' > "${WORK}/report.json"

if [[ "$PLAN_OK" == 1 ]]; then
  if ! curl -fsS --max-time 20 -X POST -H "X-PF-Sync-Token: ${TOKEN}" -H 'Content-Type: application/json' \
       --data-binary @"${WORK}/report.json" "${PF_CMS_URL}/api/cms/domains/sync/report" -o /dev/null; then
    warn "could not post the report to the CMS"
  fi
fi
[[ "$DRY_RUN" == 1 ]] && cat "${WORK}/report.json"
log "done (generation ${GENERATION}, ${#PLANNED[@]} custom domain(s), nginx ok: ${NGINX_OK})"
exit 0
