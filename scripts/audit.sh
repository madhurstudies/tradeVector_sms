#!/usr/bin/env bash
# Grep-level enforcement of the CLAUDE.md invariants that a linter cannot see.
# Runs in CI on every push.
set -uo pipefail

FAIL=0
SRC="app components lib scripts"

# Drop matches that are inside a comment — the rules are about code, and the
# code explaining a rule naturally quotes the thing it bans.
strip_comments() {
  grep -vE ':[[:space:]]*(\*|//|/\*)' || true
}

check() {
  local label="$1" pattern="$2" exclude="${3:-}"
  local hits
  hits=$(grep -rnE "$pattern" $SRC --include='*.ts' --include='*.tsx' 2>/dev/null | strip_comments)
  if [[ -n "$exclude" ]]; then
    hits=$(printf '%s' "$hits" | grep -vE "$exclude" || true)
  fi
  if [[ -n "$hits" ]]; then
    echo "✗ $label"
    echo "$hits" | sed 's/^/    /'
    FAIL=1
  else
    echo "✓ $label"
  fi
}

echo "TradeVector invariant audit"
echo

check "no new Date() / Date.now() outside lib/time/clock.ts" \
      '(new Date\(\)|Date\.now\(\))' \
      'lib/time/clock\.ts'

check "no UPDATE against append-only tables (orders, trades, ledger_entries)" \
      '\.update\((orders|trades|ledgerEntries)\)'

check "no direct Yahoo calls outside lib/market/" \
      '(query[12]\.finance\.yahoo|yahoo-finance)' \
      'lib/market/'

check "no 'any' type annotations" \
      ':\s*any\b|<any>|as any'

check "no parseFloat/Number() on a paise value" \
      '(^|[^A-Za-z])(parseFloat|Number)\([A-Za-z_.]*[Pp]aise'

echo
if [[ $FAIL -eq 0 ]]; then
  echo "All invariants hold."
else
  echo "Invariant violations found. Fix before committing."
fi
exit $FAIL
