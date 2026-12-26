#!/usr/bin/env bash
# Every agent runs this first and stops if it fails.
set -euo pipefail

EXPECTED_EMAIL="sameer.ray.work.official@gmail.com"
EXPECTED_REMOTE="s1meer/probewright"

email="$(git config user.email || echo '(unset)')"
remotes="$(git remote -v || echo '(no remotes)')"
branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '(detached)')"

echo "email:  $email"
echo "remote:"
echo "$remotes" | sed 's/^/  /'
echo "branch: $branch"

ok=true

if [[ "$email" != "$EXPECTED_EMAIL" ]]; then
  echo "whoami: FAIL — user.email is '$email', expected '$EXPECTED_EMAIL'" >&2
  ok=false
fi

if ! grep -q "$EXPECTED_REMOTE" <<<"$remotes"; then
  echo "whoami: FAIL — no remote references '$EXPECTED_REMOTE'" >&2
  ok=false
fi

if [[ "$ok" != "true" ]]; then
  exit 1
fi

echo "whoami: OK"
