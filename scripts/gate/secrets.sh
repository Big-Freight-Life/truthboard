#!/usr/bin/env bash
# Secret scan: the commits the PR adds, plus the checked-out tree. Findings are redacted.
set -euo pipefail
base="${1:?base ref}"
command -v gitleaks >/dev/null || { echo "gitleaks is not installed" >&2; exit 2; }
gitleaks git --no-banner --redact --log-opts "${base}..HEAD" .
gitleaks dir --no-banner --redact .
