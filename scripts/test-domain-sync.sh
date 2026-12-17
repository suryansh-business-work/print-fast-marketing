#!/usr/bin/env bash
#
# Dry-run test of deploy/remote/pf-domain-sync.sh (run by CI on Ubuntu; needs jq).
# Runs the agent twice against a fake plan in a scratch tree with DRY_RUN=1, so
# nothing touches the machine's Nginx, certbot or systemd, and checks the report.

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
AGENT="${ROOT}/deploy/remote/pf-domain-sync.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p "$T/cms/api/cms/domains/sync" "$T/nginx/snippets" "$T/nginx/sites-available" "$T/nginx/sites-enabled" \
  "$T/le/renewal" "$T/le/live" "$T/etc" "$T/state"
printf 'test-token\n' > "$T/etc/token"
printf '203.0.113.10\n' > "$T/etc/server-ipv4"
echo '# routing snippet' > "$T/nginx/snippets/pf-print-fast-main.conf"
echo '# routing snippet' > "$T/nginx/snippets/pf-print-fast-shop.conf"
printf 'version = 2.0\n[renewalparams]\n' > "$T/le/renewal/print-fast.com.conf"
mkdir -p "$T/le/live/print-fast.com" "$T/le/live/pf-custom-soon.example.com"

# The plan, served as a file: curl ignores the token header for file:// URLs.
cat > "$T/cms/api/cms/domains/sync/plan" <<'JSON'
{
  "generation": 7,
  "serverIpv4": "203.0.113.10",
  "renewWindowDays": 30,
  "checkEveryDays": 3,
  "forceRenewDays": 5,
  "forceRenew": [],
  "checkRequestedAt": null,
  "domains": [
    { "host": "www.example.com", "app": "print-fast-main", "mode": "serve", "redirectTo": "" },
    { "host": "shop.example.org", "app": "print-fast-shop", "mode": "serve", "redirectTo": "" },
    { "host": "old.example.com", "app": "print-fast-main", "mode": "redirect", "redirectTo": "https://print-fast.com" },
    { "host": "nodns.example.com", "app": "print-fast-main", "mode": "serve", "redirectTo": "" },
    { "host": "bad.example.com", "app": "not-an-app", "mode": "serve", "redirectTo": "" }
  ]
}
JSON

# `certbot certificates` output: one healthy lineage, one inside the 5-day force window.
SOON="$(date -u -d '+3 days' '+%Y-%m-%d %H:%M:%S+00:00')"
LATER="$(date -u -d '+70 days' '+%Y-%m-%d %H:%M:%S+00:00')"
cat > "$T/certs.txt" <<EOF
Found the following certs:
  Certificate Name: print-fast.com
    Serial Number: 1
    Key Type: ECDSA
    Domains: print-fast.com www.print-fast.com
    Expiry Date: ${LATER} (VALID: 69 days)
    Certificate Path: /etc/letsencrypt/live/print-fast.com/fullchain.pem
  Certificate Name: pf-custom-soon.example.com
    Domains: soon.example.com
    Expiry Date: ${SOON} (VALID: 2 days)
EOF

run_agent() {
  DRY_RUN=1 \
  PF_CMS_URL="file://$T/cms" \
  PF_TOKEN_FILE="$T/etc/token" \
  PF_STATE_DIR="$T/state" \
  PF_NGINX_DIR="$T/nginx" \
  PF_LE_DIR="$T/le" \
  PF_ETC_DIR="$T/etc" \
  PF_FAKE_DNS="www.example.com=203.0.113.10 shop.example.org=203.0.113.10 old.example.com=203.0.113.10" \
  PF_FAKE_CERTS="$T/certs.txt" \
  bash "$AGENT"
}

for PASS in 1 2; do
  OUT="$(run_agent 2>&1)" || { echo "$OUT"; fail "agent exited non-zero on pass ${PASS}"; }
  # The report is the top-level JSON object (from "{" to "}" at column 0); log lines follow it.
  REPORT="$(printf '%s\n' "$OUT" | awk '/^\{/{p=1} p{print} p && /^\}/{exit}')"
  [[ -n "$REPORT" ]] || { echo "$OUT"; fail "no report printed on pass ${PASS}"; }
  jq -e . >/dev/null <<< "$REPORT" || { echo "$REPORT"; fail "report is not JSON on pass ${PASS}"; }

  r() { jq -r "$1" <<< "$REPORT"; }
  [[ "$(r '.generation')" == 7 ]] || fail "generation"
  [[ "$(r '.nginxOk')" == true ]] || fail "nginxOk"
  [[ "$(r '.results | length')" == 5 ]] || fail "expected 5 results, got $(r '.results | length')"
  [[ "$(r '.results[] | select(.host=="bad.example.com") | .nginx')" == error ]] || fail "unknown app not reported as error"
  [[ "$(r '.results[] | select(.host=="nodns.example.com") | .ssl')" == pending-dns ]] || fail "missing A record not reported"
  [[ "$(r '.certificates | length')" == 2 ]] || fail "certificate inventory not parsed: $(r '.certificates')"
  [[ "$(r '.certificates[] | select(.name=="print-fast.com") | .daysLeft')" -ge 60 ]] || fail "expiry not parsed"
  echo "pass ${PASS}: report OK"
done

[[ -f "$T/nginx/sites-available/pf-custom-www.example.com.conf" ]] || fail "vhost not written"
grep -q 'include .*/pf-print-fast-main.conf;' "$T/nginx/sites-available/pf-custom-www.example.com.conf" || fail "serve vhost lacks the routing snippet"
grep -q 'return 301 https://print-fast.com$request_uri;' "$T/nginx/sites-available/pf-custom-old.example.com.conf" || fail "redirect vhost wrong"
[[ ! -f "$T/nginx/sites-available/pf-custom-bad.example.com.conf" ]] || fail "vhost written for an unknown app"
grep -Fxq 'renew_before_expiry = 30 days' "$T/le/renewal/print-fast.com.conf" || fail "renew window not written"

# A domain removed from the plan loses its vhost.
jq '.domains |= map(select(.host != "shop.example.org"))' "$T/cms/api/cms/domains/sync/plan" > "$T/plan2" && mv "$T/plan2" "$T/cms/api/cms/domains/sync/plan"
run_agent >/dev/null 2>&1 || fail "agent failed after a domain was removed"
[[ ! -e "$T/nginx/sites-available/pf-custom-shop.example.org.conf" ]] || fail "removed domain kept its vhost"

echo "pf-domain-sync dry run: all checks passed"
