#!/bin/sh
# usage: shoot.sh <url> <outdir>   (env: DUO_UDID, DUO_BUILD)
set -eu
[ $# -eq 2 ] || { echo "usage: $0 <url> <outdir>" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
build=${DUO_BUILD:-${TMPDIR:-/tmp}/duo-sim-build}
dest=${DUO_UDID:+id=$DUO_UDID}
rm -f "$out"/open-*.png "$out"/half-*.png "$out"/closed-*.png
TEST_RUNNER_SHOOT_URL=$1 TEST_RUNNER_SHOOT_OUT=$out \
  xcodebuild test -project "$here/DuoSim.xcodeproj" -scheme Shoot \
  -destination "platform=iOS Simulator,${dest:-name=RE Duo}" \
  -derivedDataPath "$build" >"$out/xcodebuild.log" 2>&1 ||
  { grep -E 'error|failed' "$out/xcodebuild.log" | head -20 >&2; exit 1; }
grep '^POSE' "$out/xcodebuild.log"
