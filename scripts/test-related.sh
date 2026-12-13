#!/usr/bin/env bash
set -euo pipefail
# Until workspaces expose test filters, run the deterministic repository unit suite.
# web-test-loop appends changed file names; those paths are intentionally ignored here.
npm test
