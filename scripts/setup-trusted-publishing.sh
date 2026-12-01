#!/usr/bin/env bash
# One-time setup: create `@nicknisi/sessions` on npm if it does not exist yet,
# then attach a GitHub Actions trusted publisher for `release.yml` via `npm trust`.
#
# Prereqs:
#   npm >= 11.15.0
#   npm login --registry=https://registry.npmjs.org   (interactive, account 2FA on)
#
# Re-running this script is safe and idempotent.
set -euo pipefail

REGISTRY="https://registry.npmjs.org"
PKG="@nicknisi/sessions"
PKG_ENC="%40nicknisi%2fsessions"
REPO="nicknisi/sessions"
WORKFLOW="release.yml"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

npm whoami --registry="$REGISTRY" >/dev/null 2>&1 || {
  echo "not logged in: run  npm login --registry=$REGISTRY" >&2
  exit 1
}

# Phase 1: npm requires a package to exist before a trusted publisher can be
# attached. Publish a tiny `0.0.0-bootstrap` placeholder under the `bootstrap`
# dist-tag if `@nicknisi/sessions` has never been published. The next GitHub
# release overwrites `latest` with the real version + 5 platform binaries.
if curl -sf "$REGISTRY/$PKG_ENC" >/dev/null 2>&1; then
  echo "== $PKG already exists on npm, skipping bootstrap publish"
else
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/bin"
  cp "$ROOT/npm/bin/sessions.mjs" "$tmp/bin/sessions.mjs"
  chmod +x "$tmp/bin/sessions.mjs"
  [ -f "$ROOT/README.md" ] && cp "$ROOT/README.md" "$tmp/README.md"
  cat >"$tmp/package.json" <<'JSON'
{
  "name": "@nicknisi/sessions",
  "version": "0.0.0-bootstrap",
  "description": "Find, resume, recall, and wrap AI coding sessions (Claude Code, Codex, Pi, OpenCode)",
  "license": "MIT",
  "type": "module",
  "bin": {
    "sessions": "bin/sessions.mjs"
  },
  "files": [
    "bin/sessions.mjs",
    "README.md"
  ],
  "engines": {
    "node": ">=18"
  },
  "repository": {
    "type": "git",
    "url": "git+https://github.com/nicknisi/sessions.git"
  },
  "homepage": "https://sessions.engineering"
}
JSON

  echo "== publishing bootstrap placeholder $PKG@0.0.0-bootstrap"
  if ! npm publish "$tmp" --access public --tag bootstrap --registry="$REGISTRY"; then
    # A publish that landed can still report 409 and take a moment to show on
    # read replicas, so poll before calling it a failure.
    found=""
    for _ in 1 2 3 4 5 6; do
      if curl -sf "$REGISTRY/$PKG_ENC/0.0.0-bootstrap" >/dev/null 2>&1; then
        found=1
        break
      fi
      sleep 5
    done
    if [ -n "$found" ]; then
      echo "== $PKG@0.0.0-bootstrap showed up after retry (replica lag) — continuing"
    else
      echo "!! bootstrap publish of $PKG failed" >&2
      exit 1
    fi
  fi
  sleep 2
fi

# Phase 2: attach the GitHub Actions OIDC trusted publisher.
if npm trust list "$PKG" --registry="$REGISTRY" 2>/dev/null | grep -q "$WORKFLOW"; then
  echo "== $PKG already trusts $REPO/$WORKFLOW, skipping"
else
  echo "== trusting $PKG -> $REPO ($WORKFLOW)"
  log="$(mktemp)"
  if npm trust github "$PKG" --file "$WORKFLOW" --repo "$REPO" --allow-publish --yes --registry="$REGISTRY" 2>&1 | tee "$log" | grep -q "E409\|409 Conflict"; then
    echo "== $PKG already has a trusted publisher (409) — verify it's $REPO/$WORKFLOW in the npm UI"
  elif [ "${PIPESTATUS[0]}" -ne 0 ]; then
    echo "!! trust failed for $PKG" >&2
    cat "$log" >&2
    rm -f "$log"
    exit 1
  fi
  rm -f "$log"
fi

echo "done — $PKG trusts $REPO via $WORKFLOW (OIDC trusted publishing active)"
