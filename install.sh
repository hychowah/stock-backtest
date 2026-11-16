#!/usr/bin/env bash
# Install this clean checkout's committed version. Does not restart the site
# or download data. Daily maintenance installs committed main automatically.
set -euo pipefail
source_dir=$(cd "$(dirname "$0")" && pwd)
exec python3 "$source_dir/ops/runtime.py" install "$source_dir"
