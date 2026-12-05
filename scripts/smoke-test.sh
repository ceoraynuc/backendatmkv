#!/usr/bin/env bash
# Production smoke test (T16.6). Usage:
#   API_URL=https://api.example.org/api FRONTEND_URL=https://app.example.org \
#   SMOKE_EMAIL=student@example.org SMOKE_PASSWORD=... ./scripts/smoke-test.sh
# Exits non-zero on the first failure. Read-only: it never writes data.
set -euo pipefail

API_URL="${API_URL:?set API_URL, e.g. https://api.example.org/api}"
FRONTEND_URL="${FRONTEND_URL:-}"
pass() { printf '  ok   %s\n' "$1"; }
fail() { printf '  FAIL %s\n' "$1"; exit 1; }

echo "Smoke testing $API_URL"

code=$(curl -s -o /tmp/mkv-health.json -w '%{http_code}' "$API_URL/health")
[ "$code" = 200 ] && grep -q '"db":"connected"' /tmp/mkv-health.json && pass "health: DB connected" || fail "health returned $code: $(cat /tmp/mkv-health.json)"

code=$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/subjects")
[ "$code" = 401 ] && pass "protected routes need a token" || fail "GET /subjects without token returned $code"

if [ -n "$FRONTEND_URL" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: $FRONTEND_URL" "$API_URL/subjects")
  [ "$code" = 204 ] && pass "CORS allows $FRONTEND_URL" || fail "CORS preflight returned $code"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: https://evil.example" "$API_URL/subjects")
  [ "$code" = 403 ] && pass "CORS blocks other origins" || fail "CORS preflight for a foreign origin returned $code"
  code=$(curl -s -o /dev/null -w '%{http_code}' "$FRONTEND_URL/login")
  [ "$code" = 200 ] && pass "frontend /login loads" || fail "frontend /login returned $code"
fi

hdr=$(curl -sI "$API_URL/health" | tr -d '\r')
echo "$hdr" | grep -qi '^strict-transport-security' && pass "HSTS header present" || fail "HSTS header missing"

if [ -n "${SMOKE_EMAIL:-}" ] && [ -n "${SMOKE_PASSWORD:-}" ]; then
  body=$(curl -s -X POST -H 'Content-Type: application/json' \
    -d "{\"email\":\"$SMOKE_EMAIL\",\"password\":\"$SMOKE_PASSWORD\"}" "$API_URL/auth/login")
  token=$(printf '%s' "$body" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
  [ -n "$token" ] && pass "login works" || fail "login failed: $body"
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" "$API_URL/user/me")
  [ "$code" = 200 ] && pass "GET /user/me with token" || fail "GET /user/me returned $code"
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" "$API_URL/subjects")
  [ "$code" = 200 ] && pass "GET /subjects with token" || fail "GET /subjects returned $code"
fi

echo "All smoke checks passed."
