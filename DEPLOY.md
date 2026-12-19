# Deploying

## Layout to aim for

```
MissingFrameWeb/
  index.html          home page
  style.css
  feedback/           the feedback page (index.html)
  feedback.js         its script: sends messages, lists approved ones from the Worker
  feedback-worker/    Cloudflare Worker source (wrangler.toml, schema.sql, src/); no secrets
  fonts/              Pixel Operator .ttf + licence (from site-assets/)
  favicon.ico, favicon-32.png, favicon-64.png, apple-touch-icon.png   (from site-assets/)
  play/               the exported game, copied unchanged from the source project's build/web/
    index.html  index.js  index.wasm  index.pck  index.audio.worklet.js
    index.audio.position.worklet.js  index.png  index.icon.png  index.apple-touch-icon.png
  .nojekyll           so GitHub Pages serves every file as is
  README.md  BRIEF.md  DEPLOY.md   (fine to keep; they reveal nothing of the story)
```

Keep `.kiro/settings/` out of git if it ever appears: Kiro's MCP config holds the PixelLab
API token. Put it in `.gitignore` from the start.

## 1. Export the game from a release tag, never from the live folder

The game is still being worked on in `~/demos/MissingFrame`, often by another session at the
same time. **Do not export from that folder and do not run Godot in it**: it may hold
half-finished, uncommitted work, and two Godot processes on one project fight over its
`.godot/` import cache. Only versions the owner has tagged (`v1.0`, `v1.1`, ...) go on the site.

Build from a separate checkout of the tag, a git worktree with its own folder and cache:

```
cd ~/demos/MissingFrame
git fetch --tags                 # if the tag was made elsewhere
git tag --list 'v*'              # pick the newest the owner asked for; v1.0 is the first
TAG=v1.0
git worktree add --detach ~/demos/MissingFrame-release $TAG
#   later releases: cd ~/demos/MissingFrame-release && git checkout --detach $TAG

cd ~/demos/MissingFrame-release
mkdir -p build/web               # build/ is not in git, and Godot will not create it
touch build/.gdignore            # or Godot imports the exported PNGs and leaves .import files in build/web
G=/Applications/Godot.app/Contents/MacOS/Godot
$G --headless --path . --import
$G --headless --path . --export-release Web build/web/index.html
```

The export preset finds the templates by absolute path in
`~/demos/MissingFrame/.godot-templates/` (not in git), so they work from the worktree too.
Tested on 18 December 2026: the `v1.0` worktree exported cleanly and printed `WEB SMOKE OK`.

Then copy `~/demos/MissingFrame-release/build/web/*` into `MissingFrameWeb/play/`, replacing
what is there, and put the sharp touch icon over Godot's smoothed one:

```
cd ~/demos/MissingFrameWeb
cp ~/demos/MissingFrame-release/build/web/* play/
cp site-assets/apple-touch-icon.png play/index.apple-touch-icon.png
```

Note which tag is live: put it in the commit message (`Web build v1.0`), and update the small
version tag beside the title in `index.html` (`<span class="version" ...>v1.0</span>`).

## 2. Test locally before publishing

```
cd ~/demos/MissingFrameWeb
python3 -m http.server 8070 --bind 127.0.0.1
```

Open http://127.0.0.1:8070/ and http://127.0.0.1:8070/play/. The source project's smoke test
runs headless Chrome against any URL and checks the game starts and its save survives a
reload; it must print `WEB SMOKE OK`:

```
cd ~/demos/MissingFrame
.venv/bin/python tools/web_smoke.py http://127.0.0.1:8070/play/index.html --reload
```

Also check by hand: the Play button works, the game takes keys after one click, and Esc
opens the game's menu, not the browser's.

## 3. Create the public repo and publish (first time)

The owner is logged in to the GitHub CLI as `YusifAghasalamli`, and git's name and email are
set. Ask the owner before creating the repo, since it is public.

```
cd ~/demos/MissingFrameWeb
git init -b main
git add -A
git commit -m "Website and web build v1.0"
gh repo create YusifAghasalamli/the-missing-frame-web --public --source=. --remote=origin
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' -c http.postBuffer=524288000 push -u origin main
gh api -X POST repos/YusifAghasalamli/the-missing-frame-web/pages -f 'source[branch]=main' -f 'source[path]=/'
```

The site appears at **https://yusifaghasalamli.github.io/the-missing-frame-web/** after a
minute or two (`gh api repos/YusifAghasalamli/the-missing-frame-web/pages` shows the status).
Because it lives under `/the-missing-frame-web/`, use **relative links only** in the home
page (`play/`, not `/play/`).

Run the smoke test against the live URL as well:
`.venv/bin/python tools/web_smoke.py https://yusifaghasalamli.github.io/the-missing-frame-web/play/index.html --reload`

## The GitHub login gotcha on this Mac

A plain `git push` fails with `HTTP 401` here: Xcode's git asks the macOS Keychain first,
which holds an old GitHub login. Either push with the `-c credential.helper=...` form above,
or (the owner's choice, not done yet) erase the stale entry once:

```
printf "protocol=https\nhost=github.com\n\n" | git credential-osxkeychain erase
```

Do not change the owner's global git config.

## Feedback Worker (Cloudflare)

The Worker and its D1 database live on the owner's free Cloudflare account (subdomain
`yusifaghasalamli`, which Cloudflare does not let us change). Wrangler runs through `npx`;
the owner logged in once with `npx wrangler login`. All commands run in `feedback-worker/`.

```
cd ~/demos/MissingFrameWeb/feedback-worker
npx wrangler deploy                                   # after editing anything in src/
npx wrangler secret put ADMIN_TOKEN                   # the owner types it; never commit it
npx wrangler d1 execute missing-frame-feedback --remote --file=schema.sql   # first time only
```

Approve messages on the admin page: **https://feedback.yusifaghasalamli.workers.dev/admin**.
Paste `ADMIN_TOKEN`, then use Approve (shows it on `/feedback/`), Hide (takes it off again)
or Delete (for good). Each takes effect the next time the feedback page is opened or
reloaded; the list is sent with `Cache-Control: no-store`. The token stays in that browser tab only;
Log out or close the tab to forget it. If the token leaks, set a new one with
`npx wrangler secret put ADMIN_TOKEN`; the old one stops working at once. Approve only
messages without spoilers.

The same from the terminal, without the token:

```
npx wrangler d1 execute missing-frame-feedback --remote \
  --command "SELECT id, created_at, rating, approved, text FROM feedback ORDER BY id DESC"
npx wrangler d1 execute missing-frame-feedback --remote --command "UPDATE feedback SET approved = 1 WHERE id = 7"
npx wrangler d1 execute missing-frame-feedback --remote --command "DELETE FROM feedback WHERE id = 7"
```

To test the admin page without touching real data, run the Worker locally with a local
database and a throwaway token, then delete both:

```
printf 'ADMIN_TOKEN=localtest\n' > .dev.vars
npx wrangler d1 execute missing-frame-feedback --local --file=schema.sql
npx wrangler dev --port 8787 --ip 127.0.0.1        # then open http://127.0.0.1:8787/admin
rm .dev.vars; rm -rf .wrangler/state
```

To test the live form, serve the site on `http://127.0.0.1:8070` (allowed by the Worker), send
a message starting with `TEST`, and delete it afterwards with
`--command "DELETE FROM feedback WHERE text LIKE 'TEST%'"`.

## Updating later

**The short way:** after exporting the new tag in the worktree (step 1), run

```
cd ~/demos/MissingFrameWeb
tools/deploy.sh            # newest tag; add a tag (tools/deploy.sh v1.4) to pick one
```

It checks the worktree is clean and at the tag and that the export is newer than the tag,
copies `build/web/` into `play/`, puts back the sharp touch icon and the back link, sets the
home page version tag, runs the local smoke test, asks before pushing, waits for the live
site, and runs the live smoke test. It stops with a message if anything is off, and undoes
its changes if the local test fails. `-y` skips the question; `--no-push` only copies and
tests locally, then undoes the changes. It never runs Godot.

The same by hand:

1. The owner names the new tag. Check it out in the worktree, export, and copy it in (step 1).
   Set the version tag in `index.html` to the new tag.
2. Smoke-test locally (step 2).
3. `git add -A && git commit -m "Web build vX.Y" && git push` (with the credential form if
   needed). GitHub Pages redeploys by itself.

Browsers cache `index.pck` and `index.wasm`. If players report an old version, that is
usually the cache; GitHub Pages sends a 10-minute cache header, so it clears itself.
