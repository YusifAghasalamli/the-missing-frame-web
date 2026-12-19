# Website brief

## Goal

A simple, quiet website where people can play *The Missing Frame* in the browser. Static
files, plus one small Worker for feedback: no accounts and no analytics. The game saves
progress in the player's browser by itself (Godot keeps `user://` in IndexedDB).

## The owner's rules

- **Do not reveal what the game is about.** No plot, no setting summary, no character names,
  no story screenshots, nothing from the ending or the end-credits films. The title and the
  play button are enough.
- **Keep it simple.** No frameworks, no build step, no trackers, no cookie banner. Three pages
  (home, play, feedback). The one backend (owner's decision, 19 December 2026) is the feedback
  Worker below; the only site script is `feedback.js`.
- Controls and practical notes are welcome (see below).

## Feedback

- **`/feedback/`** has two sections. "Send feedback": a 1 to 5 rating and a message of up to
  1000 characters, with no name, account or cookie. "All feedback": every approved message,
  newest first, loaded from the Worker.
- The form posts to `https://feedback.yusifaghasalamli.workers.dev/feedback` (code in
  `feedback-worker/`, database Cloudflare D1 `missing-frame-feedback`). The Worker accepts
  posts only from the site's origin (and `http://127.0.0.1:8070` for local tests), limits each
  visitor to about 3 messages a minute, drops posts that fill the hidden honeypot field, and
  stores only the time, rating, text and an approved flag. Every message starts unapproved.
- Nothing a visitor writes appears by itself: the owner approves each message on the admin
  page, `https://feedback.yusifaghasalamli.workers.dev/admin` (served by the Worker, not linked
  from the site, protected by `ADMIN_TOKEN`). Approve, Hide and Delete take effect at once:
  the next time anyone opens or reloads `/feedback/` (the list is never cached).
- Each shown message gets a random name ("Kind Sparrow 44") and a 7x7 mirrored pixel avatar
  in the site's colours, both made in the browser from a hash of the message text. No images
  are stored or generated elsewhere.

## Pages

1. **`/` (home):** the title, a large **Play** button linking to `play/`, a smaller
   **Feedback** link beside it, the controls, the notes, and the credits. One screen on a
   laptop if it can be, with no long scrolling.
2. **`/play/`:** the game itself, the exported `index.html` and its files, full window.
   Add only a small, unobtrusive "back" link to `/` if it does not cover the game (the game
   keeps the keyboard focus, so the link must not steal it on load).
3. **`/feedback/`:** see "Feedback" above.

## Text to use

Title: **The Missing Frame**

Controls (these are the game's real bindings, from `project.godot` and its Controls page):

| Action | Keys |
|---|---|
| Walk | Arrow keys or WASD |
| Look, talk, use | E (also Space or Enter) |
| Use a carried thing | E on something, then pick it from the list |
| Journal (notes, carried things, cards) | J (also Tab); left and right turn the pages |
| Combine | In Carried, C on one thing, then E on the other |
| Back | Esc (also Backspace) |
| Menu: controls, volume, steadier hands, start over | Esc |

Notes:

- Best on a desktop browser with a keyboard. Phones and tablets work too, with on-screen touch
  controls (since v1.1); turn the device sideways.
- Sound on, ideally headphones.
- About an hour to play.
- Progress saves automatically in this browser. Clearing site data, or a different browser
  or device, starts over.
- Click the game once if keys do nothing (the page needs focus).

Credits, the same as the game's own end credits (keep the AI line, the owner asked for it):

- Built with the help of AI: Kiro, AI assistant (code, writing, music); PixelLab,
  pixellab.ai (characters, maps, reel films).
- Font: Pixel Operator by Jayvee Enaguas (CC0).
- Sound effects: Kenney, kenney.nl (CC0). Ambience and music synthesised in code.
- Made with Godot Engine (godotengine.org/license). Godot's MIT notice must be reachable
  from the site: a link to https://godotengine.org/license is enough.

The page may say "© 2026 Yusif Aghasalamli" unless the owner says otherwise.

## Logo and icons

The logo is a pixel-art film reel (PixelLab, `site-assets/logo_candidates/reel_8.png`, the
owner's choice; the other candidates are kept beside it). Never use the Godot logo. Every
size below is a whole-number enlargement of the 32 px original, so keep
`image-rendering: pixelated` wherever it is shown:

| File in `site-assets/` | Size | Use |
|---|---|---|
| `favicon.ico` | 32 + 64 | `<link rel="icon" href="favicon.ico" sizes="any">` |
| `favicon-32.png`, `favicon-64.png` | 32, 64 | `<link rel="icon" type="image/png" ...>` |
| `apple-touch-icon.png` | 180, on INK | `<link rel="apple-touch-icon" ...>` |
| `icon-192.png`, `icon-512.png` | 192, 512 | a web manifest, if one is ever added |
| `logo.png` | 32 | the home page title, shown at 4x or 6x |

The game itself uses the same logo (`config/icon` in the source project), so the exported
`play/index.icon.png` is the reel too. Godot resizes the export's 180 px touch icon with
smoothing, so after copying a build into `play/`, replace `play/index.apple-touch-icon.png`
with `site-assets/apple-touch-icon.png`.

## Look

Match the game: dark, warm, pixel type, nothing glossy. Use the font in `site-assets/`
(`PixelOperator.ttf` for text, `PixelOperator8.ttf` for small labels), with
`image-rendering: pixelated` on any image, and these colours from the game's
`scripts/ui/ui_style.gd`:

| Name | Hex | Use |
|---|---|---|
| INK | `#14121a` | page background |
| NIGHT | `#1e2230` | panels |
| WORN_BROWN | `#6b5544` | borders, rules |
| PLASTER | `#8c7a66` | secondary text |
| PAPER | `#d9cfb8` | main text |
| AMBER | `#c08a3e` | headings, the Play button |
| LAMP | `#e0b860` | button hover |

Favicon and touch icon: see "Logo and icons" above.

Accessibility: real text, not images of text; visible keyboard focus on the Play button;
enough contrast (PAPER on INK is fine); `lang="en"`.

## Technical facts about the build

- Godot 4.7.1, Web export, **no threads** (`variant/thread_support=false`). So it needs no
  COOP/COEP headers and runs on GitHub Pages as is. Do not switch to a threaded template.
- Viewport 640×360, integer scaling; the export's canvas resize policy is 2 (it fills the
  window), so `/play/` should give it the whole window.
- Files and sizes (18 December 2026): `index.wasm` 39.5 MB (10.1 MB gzipped; the Godot
  engine itself, the same for any Godot game), `index.pck` 12.6 MB (the game's content),
  `index.js` 0.3 MB, plus two audio worklets, `index.html` and icons.
- **Cloudflare Pages cannot host it**: its hard limit is 25 MiB per file and `index.wasm` is
  larger. GitHub Pages has no such limit (GitHub refuses files over 100 MB, warns over 50).
  Cloudflare can later sit in front of GitHub Pages as a custom-domain proxy, which has no
  file-size limit, if the owner buys a domain.
- The `.pck` can be unpacked by anyone with free tools, like any web game's files. That is
  accepted; it is why the source repo is private and nothing else goes here.
