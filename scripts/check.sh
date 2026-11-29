#!/usr/bin/env bash
# Full pre-commit check: types, lint, model checks, production build.
#
# The model checks run here rather than being optional extras: the placement
# scorer shipped untested and rated an A2/B1 learner as C2, and the calibration
# controller then pushed them further up. Neither failure was visible from
# types or lint.
set -u
cd "$(dirname "$0")/.." || exit 1
source ~/.nvm/nvm.sh >/dev/null 2>&1
nvm use "$(cat "$(dirname "$0")/../.nvmrc")" >/dev/null 2>&1

fail=0
step() {
  echo "--- $1 ---"
  shift
  if "$@"; then :; else fail=1; echo "^^ FAILED"; fi
}

step tsc npx tsc --noEmit
step eslint npx eslint .
step "placement scoring" npx tsx scripts/check-placement.ts
step "calibration" npx tsx scripts/check-calibration.ts
step "language contract" npx tsx scripts/check-language.ts
step "HSK placement data" npx tsx scripts/check-hsk.ts
step "profile migration" npx tsx scripts/check-migration.ts
step "progress" npx tsx scripts/check-progress.ts
step "spending limits" npx tsx scripts/check-limits.ts
step "topic terms" npx tsx scripts/check-terms.ts
step "assembled phrases" npx tsx scripts/check-phrases.ts
step "starting points" npx tsx scripts/check-suggestions.ts
step "chip order" npx tsx scripts/check-chips.ts
step "word list" npx tsx scripts/check-vocabulary.ts
step "sign-in and claiming" npx tsx scripts/check-auth.ts
step "passkey storage" npx tsx scripts/check-passkeys.ts
step "dialogue turns" npx tsx scripts/check-dialogue.ts
step "audio streaming" npx tsx scripts/check-tts-pipe.ts
step "voice languages" npx tsx scripts/check-voices.ts
step "sign-in email" npx tsx scripts/check-signin-email.ts
step "usage emission" npx tsx scripts/check-usage.ts
step "user counts" npx tsx scripts/check-user-counts.ts
step "lookup recycling" npx tsx scripts/check-recycle.ts
step "prefetch" npx tsx scripts/check-prefetch.ts
step "model chain" npx tsx scripts/check-llm-chain.ts
step "state survives deploys" npx tsx scripts/check-paths.ts
step "next build" npx next build

echo
if [ "$fail" -eq 0 ]; then echo "all checks passed"; else echo "SOME CHECKS FAILED"; fi
exit "$fail"
