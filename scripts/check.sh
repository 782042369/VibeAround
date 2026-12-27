#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

SKIP_DOC_LINT=0
for arg in "$@"; do
  if [[ "$arg" == "--skip-doc-lint" ]]; then
    SKIP_DOC_LINT=1
  else
    echo "Unknown argument: $arg" >&2
    exit 2
  fi
done

echo "==> [1/5] cargo test --workspace"
cargo test --manifest-path src/Cargo.toml --workspace

echo "==> [2/5] bun test (wire contract + desktop-ui qa)"
bun test src/shared/client-ts/qa/ src/desktop-ui/qa/

echo "==> [3/5] desktop-ui build"
bun run --cwd src/desktop-ui build

export PYTHONDONTWRITEBYTECODE=1
echo "==> [4/5] python skill script unit tests"
python3 -m unittest scripts/test_skill_scripts.py

echo "==> [5/5] skill/doc contract lint"
if [[ "$SKIP_DOC_LINT" -eq 1 ]]; then
  python3 scripts/check_skills_contracts.py --code-only
else
  python3 scripts/check_skills_contracts.py
fi

echo "==> ALL CHECKS PASSED"
