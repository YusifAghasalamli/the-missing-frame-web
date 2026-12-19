#!/bin/bash
# Deploy an already-exported game build to the website (GitHub Pages).
#
#   tools/deploy.sh            deploy the newest v* tag, asking before the push
#   tools/deploy.sh v1.3.1     deploy that tag
#   tools/deploy.sh -y         do not ask before the push
#   tools/deploy.sh --no-push  copy and smoke-test locally only, then undo the changes
#
# It never runs Godot. Export first, in the release worktree (DEPLOY.md, step 1):
#   ~/demos/MissingFrame-release checked out at the tag, with build/web/ exported from it.
#
# Steps: check the worktree is clean and at the tag, and its export is newer than the tag ->
# check this repo is clean and up to date -> copy build/web into play/, put back the sharp
# touch icon and the back link, set the home page version tag -> local smoke test ->
# commit "Web build <tag>" and push -> wait for the live site -> live smoke test.

set -euo pipefail

SITE="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$HOME/demos/MissingFrame"
REL="$HOME/demos/MissingFrame-release"
LIVE="https://yusifaghasalamli.github.io/the-missing-frame-web"
PORT=8070
FILES="index.html index.js index.wasm index.pck index.audio.worklet.js index.audio.position.worklet.js index.png index.icon.png index.apple-touch-icon.png"

TAG=""
ASK=1
PUSH=1
for arg in "$@"; do
  case "$arg" in
    -y|--yes) ASK=0 ;;
    --no-push) PUSH=0 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    v*) TAG="$arg" ;;
    *) echo "Unknown argument: $arg (see --help)"; exit 2 ;;
  esac
done

say()  { printf '\n== %s\n' "$*"; }
fail() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

# web_smoke.py always uses Chrome's debugging port 9333, so two smoke tests cannot run at
# once (the game session may be running its own). Wait up to 5 minutes for the port.
wait_for_smoke_port() {
  local i
  for i in $(seq 1 60); do
    lsof -nP -iTCP:9333 -sTCP:LISTEN >/dev/null 2>&1 || return 0
    [ "$i" = 1 ] && echo "Another smoke test is using port 9333; waiting for it to finish..."
    sleep 5
  done
  return 1
}

# ---- 1. The release worktree and its export ----
say "Checking the release worktree"
[ -d "$REL/.git" ] || [ -f "$REL/.git" ] || fail "$REL is not a git worktree (see DEPLOY.md, step 1)."
git -C "$SRC" fetch --tags -q 2>/dev/null || echo "(could not fetch tags; using local tags)"
if [ -z "$TAG" ]; then
  TAG="$(git -C "$SRC" tag --list 'v*' --sort=-version:refname | head -1)"
  [ -n "$TAG" ] || fail "No v* tags found in $SRC."
fi
git -C "$SRC" rev-parse -q --verify "refs/tags/$TAG" >/dev/null || fail "Tag $TAG does not exist."

HERE="$(git -C "$REL" describe --tags --exact-match 2>/dev/null || true)"
[ "$(git -C "$REL" rev-parse HEAD)" = "$(git -C "$SRC" rev-parse "$TAG^{commit}")" ] \
  || fail "The worktree is at '${HERE:-$(git -C "$REL" rev-parse --short HEAD)}', not $TAG. Run: cd $REL && git checkout --detach $TAG, then export."
[ -z "$(git -C "$REL" status --porcelain --untracked-files=no)" ] \
  || fail "The worktree has changes to tracked files; export only from a clean tag."

for f in $FILES; do
  [ -f "$REL/build/web/$f" ] || fail "Missing $REL/build/web/$f. Export first (DEPLOY.md, step 1)."
done
TAG_TIME="$(git -C "$REL" log -1 --format=%ct)"
PCK_TIME="$(stat -f %m "$REL/build/web/index.pck")"
[ "$PCK_TIME" -ge "$TAG_TIME" ] \
  || fail "build/web is older than $TAG; it was exported from an earlier version. Export again."
echo "Tag $TAG, export from $(date -r "$PCK_TIME" '+%Y-%m-%d %H:%M')."

# ---- 2. This repo ----
say "Checking the website repo"
cd "$SITE"
[ -z "$(git status --porcelain)" ] || fail "The website repo has uncommitted changes. Commit or remove them first."
git fetch -q origin || fail "git fetch failed."
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] \
  || fail "The local main is not the same as origin/main. Pull or push first."

restore() { git checkout -q -- index.html play; }

# ---- 3. Copy the build in ----
say "Copying the build into play/"
for f in $FILES; do cp "$REL/build/web/$f" "play/$f"; done
cp site-assets/apple-touch-icon.png play/index.apple-touch-icon.png
TAG="$TAG" python3 - <<'PY'
import os, re
tag = os.environ["TAG"]
p = "play/index.html"
s = open(p).read()
canvas = '<canvas id="canvas">\n\t\t\tYour browser does not support the canvas tag.\n\t\t</canvas>\n'
if "back-link" not in s:
    if canvas not in s:
        raise SystemExit("The exported play/index.html has changed; cannot place the back link.")
    s = s.replace(canvas, canvas + '\t\t<a id="back-link" href="../" tabindex="-1" style="position:fixed;right:4px;bottom:2px;z-index:2;font:12px monospace;color:#8c7a66;opacity:0.6;text-decoration:none">&larr; back</a>\n', 1)
    open(p, "w").write(s)
h = "index.html"
s = open(h).read()
s2, n = re.subn(r'(<span class="version" title="Game version">)[^<]*(</span>)', r"\g<1>" + tag + r"\g<2>", s)
if n != 1:
    raise SystemExit("Could not find the version tag in index.html.")
open(h, "w").write(s2)
PY
CHANGED="$(git status --porcelain)"
if [ -z "$CHANGED" ] && [ "$PUSH" = 1 ]; then
  echo "Nothing changed: $TAG is already live at $LIVE/"
  exit 0
fi
echo "${CHANGED:-(no changes; --no-push test run)}"

# ---- 4. Local smoke test ----
say "Local smoke test"
if curl -s -o /dev/null "http://127.0.0.1:$PORT/"; then
  restore; fail "Port $PORT is already in use. Stop whatever runs there and try again."
fi
python3 -m http.server "$PORT" --bind 127.0.0.1 >/tmp/mf_deploy_server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
sleep 1.5
wait_for_smoke_port || { restore; fail "Port 9333 stayed busy for 5 minutes (another smoke test). Try again later."; }
(cd "$SRC" && .venv/bin/python tools/web_smoke.py "http://127.0.0.1:$PORT/play/index.html" --reload) >/tmp/mf_deploy_smoke.log 2>&1 || true
tail -3 /tmp/mf_deploy_smoke.log
if ! grep -q "WEB SMOKE OK" /tmp/mf_deploy_smoke.log; then
  restore; fail "Local smoke test failed (full output: /tmp/mf_deploy_smoke.log). Nothing was pushed; play/ and index.html are back as they were."
fi
kill $SERVER 2>/dev/null || true
wait $SERVER 2>/dev/null || true
trap - EXIT

if [ "$PUSH" = 0 ]; then
  restore
  say "Test run done (--no-push): the smoke test passed and the changes were undone."
  exit 0
fi

# ---- 5. Commit and push ----
if [ "$ASK" = 1 ]; then
  printf '\nPush %s to the live site? [y/N] ' "$TAG"
  read -r answer
  case "$answer" in y|Y|yes) ;; *) restore; echo "Not pushed; changes undone."; exit 0 ;; esac
fi
say "Committing and pushing"
git add index.html play
git commit -q -m "Web build $TAG"
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' -c http.postBuffer=524288000 push -q origin main \
  || fail "Push failed. The commit is local only; fix the problem and run: git push"
COMMIT="$(git rev-parse --short HEAD)"
echo "Pushed $COMMIT."

# ---- 6. Wait for GitHub Pages, then check the live site ----
say "Waiting for the live site (usually 1 to 3 minutes)"
PCK_SIZE="$(stat -f %z play/index.pck)"
for i in $(seq 1 40); do
  sleep 15
  HOME_HTML="$(curl -s "$LIVE/?v=$COMMIT-$i" || true)"
  PLAY_HTML="$(curl -s "$LIVE/play/index.html?v=$COMMIT-$i" || true)"
  if grep -q "Game version\">$TAG<" <<<"$HOME_HTML" \
     && grep -q "\"index.pck\":$PCK_SIZE" <<<"$PLAY_HTML" \
     && grep -q "back-link" <<<"$PLAY_HTML"; then
    echo "Live: home page shows $TAG, game page loads the new index.pck."
    break
  fi
  [ "$i" = 40 ] && fail "The live site did not update within 10 minutes. Check: gh api repos/YusifAghasalamli/the-missing-frame-web/pages/builds/latest"
done

say "Live smoke test (the first load can take a minute on a slow connection)"
wait_for_smoke_port || fail "Port 9333 stayed busy for 5 minutes. $TAG is pushed as $COMMIT; run the live smoke test by hand later (DEPLOY.md)."
(cd "$SRC" && .venv/bin/python tools/web_smoke.py "$LIVE/play/index.html" --reload --seconds 120) >/tmp/mf_deploy_smoke.log 2>&1 || true
tail -3 /tmp/mf_deploy_smoke.log
if grep -q "WEB SMOKE OK" /tmp/mf_deploy_smoke.log; then
  say "Done: $TAG is live at $LIVE/"
else
  fail "The live smoke test failed (full output: /tmp/mf_deploy_smoke.log). $TAG was pushed as $COMMIT; check $LIVE/play/ by hand, or deploy the previous tag again."
fi
