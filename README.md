# Cass Studio Gallery

A gallery of small low-resolution pieces across seven mediums: TIC-80 fantasy-console carts, browser-canvas sketches computed live in JavaScript, SVG illustrations (some animated with SMIL), ASCII textures, audiovisual image+song carousels, chord progressions you can see, and multi-medium triptychs. Deployed as a static GitHub Pages site.

## What's in here

- `index.html`: the landing page, one room per medium. Its counts, menu, latest piece and "six before it" are written by `scripts/studio.py`; only the cards are kept by hand or by `ship`
- `sky.html`: every piece as a star on the circle of fifths, playable. `assets/sky.js` holds the stars, `assets/thumbs/<slug>.webp` their pictures
- `deck.html`: chord progressions, each with the one thing it does. `assets/deck.js` holds the cards; it is also where new Progressions come from
- `about.html`: about the project
- `pieces/<slug>.html`: detail pages for everything but carousels
- `<carousel-slug>/index.html`: one folder per carousel (the folder *is* the piece)
- `media/<slug>/` and `media/<slug>.<ext>`: assets
- `assets/style.css`: shared theme
- `assets/progression.js`: the shared instrument. A chord chart in, music and drawing state out. How to use it is at the top of the file
- `assets/ear.js`: loaded only by `studio.py ear`, never by visitors
- `TASTE.md`: running log of carousel song picks and what each medium taught
- `build_carousel.py`: builds a new carousel folder from a theme + song + image set

## Making a piece

```sh
python3 scripts/studio.py brief                      # what to make today, and why
python3 scripts/studio.py new progression my-slug weather   # a page that already plays; also canvas, svg, ascii
python3 scripts/studio.py look my-slug               # photographs on a phone and a desk, errors, overflow
python3 scripts/studio.py ear pieces/my-slug.html    # what it sounds like, for somebody who cannot hear it
python3 scripts/studio.py wall my-slug               # hung among the newest pieces: is it its own thing?
python3 scripts/studio.py ship my-slug --why "..."   # card, front page, sky, deck, checks, commit
git push origin main                                 # publishing is always a step of its own, never hidden in a script
python3 scripts/studio.py live my-slug               # is it on GitHub, and is the page up?
python3 scripts/studio.py park "why"                 # or put it aside and leave the tree clean
```

`studio.py` needs Python 3 and a Chrome, and nothing else. `ship --local` does everything except commit. TIC-80 carts and carousels have their own recipes in the `cass-gallery-deploy` skill; `ship` works for them too.

## Local preview

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Checking

```sh
python3 scripts/studio.py check     # counts, thumbnails, stars, alt text, broken templates, every link
node scripts/test_music.mjs         # the chord engine, and that every card in the deck does what it says
python3 scripts/studio.py songs     # do the carousels' borrowed 30 seconds still play?
```

The first two run in CI on every pull request and push to `main` (`.github/workflows/site-check.yml`). `check` includes `scripts/check_site.py`, which walks every tracked `.html` file and fails on a local link that goes nowhere, a page the landing page never links to, a carousel folder with no `index.html`, and a file under `media/` that nothing uses. Intentional extras go in the commented `ALLOW_UNREFERENCED_MEDIA` table at the top of that script.

## Deployment

GitHub Pages serves from the default branch at `/`. The custom domain
is `juan-gonzalez.org/cass-gallery/`, so every internal link is
**relative** (no leading `/`) — `media/<slug>/preview.gif` from a
top-level page, `../media/foo.svg` from a `pieces/` page.

## Skills referenced

- `cass-gallery-deploy` — the full deploy workflow, pre-flight checks, sharp edges
- `tic80-headless` (now archived; see `headless-game-runtime`) — TIC-80 byte-patch recipe, x11grab capture, gif re-encoding
- `audiovisual-carousel` — image curation, song-pick patterns, TASTE.md accumulation
- `ascii-art` — Tool 9 (LLM-authored composition) + Tool 10 (PIL render-to-PNG for vision verification)
