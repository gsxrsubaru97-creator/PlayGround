#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
PROJECT_DIR="$(cd "$PROJECT_DIR" && pwd)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
RUNNER_TEMP="${RUNNER_TEMP:-/home/runner/work/_temp}"
DEPLOYMENT_DIR="$RUNNER_TEMP/omgithub-web"
DIST_DIR="$PROJECT_DIR/dist"

run_timed() {
  /usr/bin/time -p "$@"
}

[[ "$PROJECT_DIR" = /* ]] || { echo 'PROJECT_DIR must be absolute.' >&2; exit 1; }
[[ "$PORT" =~ ^[0-9]+$ ]] || { echo 'PORT must be numeric.' >&2; exit 1; }

run_timed mkdir -p "$DIST_DIR" "$DEPLOYMENT_DIR"

# This project is a dependency-free static game; the build is its HTML copied to dist/.
run_timed cp "$PROJECT_DIR/index.html" "$DIST_DIR/index.html"

run_timed python3 -c 'import json,os,sys; json.dump({"project":os.path.realpath(sys.argv[1]),"directory":os.path.realpath(sys.argv[2])},open(sys.argv[3],"w"))' \
  "$PROJECT_DIR" "$DIST_DIR" "$DEPLOYMENT_DIR/deployment-output.json"

export PORT
run_timed python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$DIST_DIR"
