#!/usr/bin/env python3
"""studio.py: eyes, ears and hands for whoever makes the next piece.

  brief                  what to make today, and why: medium, cards, colours, what is worn out
  new MEDIUM SLUG [CARD] start a page that already works (progression, canvas, svg, ascii)

  look PAGE [SECONDS]    photograph a page on a phone and on a desk; report errors and overflow
  ear PAGE|AUDIO         listen to a progression: levels, chords, clicks, and a picture of it
  wall SLUG              hang it among the newest pieces and say which ones it resembles
  still PAGE BEAT [CROP] save a progression at one beat as its gallery picture

  ship SLUG --why "..."  card, front page, sky, deck, checks, commit; then it prints the git push to run
  ship --polish "..."    the same checks and commit for work that is not a new piece
  live [SLUG]            after the push: is it on GitHub, and is the page up?
  park "why"             put unfinished work on a branch and leave the tree clean
  unpark BRANCH          bring it back

  sky [--all]            give every new piece its thumbnail, its star and its chord
  check                  is everything on the front page true?
  songs                  do the carousels' borrowed songs still play?
"""
import argparse, base64, collections, datetime, glob, html, http.server, json, math, os, random, re, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("STUDIO_OUT", "/tmp/cass-studio")


def chrome():
    found = sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium*/chrome*/*chrome*")), reverse=True)
    found = [f for f in found if os.access(f, os.X_OK) and os.path.basename(f) in ("chrome", "chrome-headless-shell")]
    found.sort(key=lambda f: "headless" not in f)
    found += [p for p in map(shutil.which, ("chromium", "google-chrome", "chrome")) if p]
    if not found:
        sys.exit("studio: no Chrome found")
    return found[0]


LOOK = """<script>setTimeout(() => {
  const wide = [...document.querySelectorAll('body *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 3);
  fetch('/__studio', { method: 'POST', body: JSON.stringify({ tall: document.documentElement.scrollHeight, over: document.documentElement.scrollWidth - innerWidth,
    wide: wide.map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : e.className && e.className.baseVal === undefined ? '.' + e.className : '')),
    broken: [...document.images].filter(i => i.complete && !i.naturalWidth && i.loading !== 'lazy').map(i => i.getAttribute('src')) }) });
}, 900);</script>"""


class Desk(http.server.SimpleHTTPRequestHandler):
    """Serves the gallery to a headless browser and takes back what the page reports."""
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.endswith("?look"):  # the page itself, asked to say how it fits
            with open(os.path.join(ROOT, self.path[1:].split("?")[0]), encoding="utf-8") as f:
                body = (f.read() + LOOK).encode()
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        elif self.path.startswith("/__file/"):  # one audio file named on the command line
            with open(self.server.extra, "rb") as f:
                body = f.read()
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body)
        elif self.path.split("?")[0] in self.server.pages:
            body = self.server.pages[self.path.split("?")[0]].encode()
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        elif self.path == "/__ear":
            body = b'<!doctype html><script src="/assets/ear.js" data-file="/__file/x"></script>'
            self.send_response(200); self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        else:
            super().do_GET()

    def do_POST(self):
        self.server.report = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(204); self.end_headers()
        self.server.done.set()


def open_desk(extra=None, pages=None):
    desk = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Desk)
    desk.done, desk.report, desk.extra, desk.pages = threading.Event(), None, extra, pages or {}
    threading.Thread(target=desk.serve_forever, daemon=True).start()
    return desk


def shoot(path, out, size, scale="1", pages=None, wait=3000):
    """Photograph one page, whole window. Returns whether it worked, what the page reported, and its errors."""
    desk, profile = open_desk(pages=pages), tempfile.mkdtemp(prefix="studio-")
    log = ""
    try:
        log = subprocess.run([chrome(), "--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--enable-logging=stderr", "--v=0",
                              "--user-data-dir=" + profile, "--window-size=" + size, "--force-device-scale-factor=" + str(scale),
                              "--virtual-time-budget=%d" % wait, "--screenshot=" + out,
                              "http://127.0.0.1:%d/%s" % (desk.server_port, path)],
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60).stderr.decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        log = "CONSOLE: error: the page never settled; is something looping without a pause?"
    finally:
        desk.shutdown(); shutil.rmtree(profile, ignore_errors=True)
    return os.path.exists(out), desk.report, complaints(log)


def complaints(log):
    """What the page's console held against it, without the noise every page makes."""
    out = [re.sub(r"^.*?CONSOLE[^\]]*\]\s*", "", l).strip()[:260] for l in log.splitlines() if "CONSOLE" in l and ("rror" in l or "ailed" in l)]
    return [l for l in dict.fromkeys(out) if "favicon" not in l]


def visit(path, seconds=90, extra=None, size="900,1400", scale="1", pages=None):
    """Open one page in a throwaway browser and wait for it to report back."""
    desk = open_desk(extra, pages)
    profile = tempfile.mkdtemp(prefix="studio-")
    log = open(os.path.join(profile, "log"), "w+")
    browser = subprocess.Popen(
        [chrome(), "--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--mute-audio",
         "--enable-logging=stderr", "--v=0", "--remote-debugging-port=0",
         "--user-data-dir=" + profile, "--window-size=" + size, "--force-device-scale-factor=" + scale,
         "http://127.0.0.1:%d/%s" % (desk.server_port, path)], stdout=log, stderr=log)
    try:
        broken = None
        while seconds > 0 and not desk.done.wait(0.5):
            seconds -= 0.5
            if broken is None and "Uncaught" in open(log.name).read():
                broken = seconds  # a page that has crashed will not report; give it a moment, then stop
            if broken is not None and broken - seconds > 4:
                break
    finally:
        browser.terminate()
        try:
            browser.wait(5)
        except subprocess.TimeoutExpired:
            browser.kill()
        desk.shutdown()
        log.seek(0)
        errors = complaints(log.read())
        log.close(); shutil.rmtree(profile, ignore_errors=True)
    return desk.report, errors


def picture(data, name):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    with open(path, "wb") as f:
        f.write(base64.b64decode(data.split(",", 1)[1]))
    return path


def ear(args):
    target, _, card = args[0].partition(":")
    full = os.path.abspath(target)
    audio = not target.endswith(".html")
    page = "__ear" if audio else os.path.relpath(full, ROOT) + "#ear" + ("&card=" + card if card else "")
    started = time.time()
    r, errors = visit(page, extra=full if audio else None)
    for e in errors:
        print("page error:", e)
    if not r or r.get("error"):
        print("studio: could not hear it.", (r or {}).get("error", "The page never reported back; does it use assets/progression.js and call mount()?"))
        return 1
    name = card or os.path.splitext(os.path.basename(target))[0]
    loop = "  loop %ss" % r["loop"] if r.get("loop") else ""
    print("%s  %s%s  peak %.2f  rms %.2f  on a phone %.2f  loud-to-quiet %s dB  bass share %d%%  (%.0fs to check)" % (
        name, r.get("key", ""), loop, r["peak"], r["rms"], r["phone"], r["range"], r["low"] * 100, time.time() - started))
    for h in (r.get("heard") or [])[:24]:
        print("  %6.1fs  %-10s %-10s %-8s match %3d%%  %5.1f dB  notes %s" % (
            h["at"], h["chord"], h["numeral"], h["role"], h["match"] * 100, h["level"], " ".join(map(str, h["notes"]))))
    if "motion" in r:
        print("  voices move %.2f semitones per change; top line %s" % (r["motion"], " ".join(map(str, r["top"][:16]))))
    for f in r["flags"]:
        print(" ", f)
    print("  sound picture:", picture(r["picture"], name + "-ear.png"))
    if r.get("strip"):
        print("  what it looks like chord by chord:", picture(r["strip"], name + "-strip.png"))
    return 1 if any(f.startswith("FAIL") for f in r["flags"]) or errors else 0


def still(args):
    beat, crop = args[1], ("&crop=" + args[2]) if len(args) > 2 else ""
    slug = os.path.splitext(os.path.basename(args[0]))[0]
    r, errors = visit("pieces/%s.html#ear&still=%s%s" % (slug, beat, crop), 20, scale="1.5")
    for e in errors:
        print("page error:", e)
    if not r or not r.get("still"):
        print("studio: no picture came back.", (r or {}).get("error", "Does the page use assets/progression.js?"))
        return 1
    folder = os.path.join(ROOT, "media", slug)
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "preview.webp")
    old = "media/%s/preview.png" % slug  # an earlier still of this same new piece
    if os.path.exists(os.path.join(ROOT, old)) and not git("ls-files", old):
        os.remove(os.path.join(ROOT, old))
    with open(path, "wb") as f:
        f.write(base64.b64decode(r["still"].split(",", 1)[1]))
    print("wrote", os.path.relpath(path, ROOT), "%d KB" % (os.path.getsize(path) // 1024))
    return 0


# ---------------------------------------------------------------- the gallery itself

# In page order: section id, heading, tag, and what one of them is called.
SECTIONS = [
    ("progression", "Progressions", "Progression", "chord charts that play themselves"),
    ("carousel", "Audiovisual", "Carousel", "photographs and a song"),
    ("tic80", "Fantasy Consoles", "TIC-80", "carts in 64 KB"),
    ("canvas", "Browser Canvas", "Canvas", "computed while you watch"),
    ("svg", "Vector", "SVG", "drawn with coordinates"),
    ("ascii", "Text", "ASCII", "nothing but characters"),
    ("triptych", "Triptychs", "Triptych", "one picture, three mediums"),
]
MEDIA = tuple(s[0] for s in SECTIONS)
TAGS = {s[0]: s[2] for s in SECTIONS}


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


def write(name, text):
    with open(os.path.join(ROOT, name), "w", encoding="utf-8") as f:
        f.write(text)


def plain(markup):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", markup))).strip()


def cards():
    """Every card on the landing page, in page order."""
    out = []
    for m in re.finditer(r'<a class="cart-card".*?</a>', read("index.html"), re.S):
        c = m.group(0)
        head = re.search(r"<h3>(.*?)</h3>", c, re.S).group(1)
        tag = re.search(r'media-tag ([a-z0-9]+)', head)
        href = re.search(r'href="([^"]+)"', c).group(1)
        body = c.index('<div class="body">')
        out.append({
            "href": href, "slug": href.split("/")[0] if href.endswith("/index.html") else os.path.splitext(os.path.basename(href))[0],
            "title": plain(re.sub(r"<span.*?</span>", "", head, flags=re.S)), "medium": tag.group(1) if tag else "tic80",
            "date": re.search(r'class="date">\s*([\d-]{10})', c).group(1),
            "text": plain(" ".join(re.findall(r"<p>(.*?)</p>", c, re.S))),
            "alt": html.unescape((re.search(r'alt="([^"]*)"', c) or [0, ""])[1]),
            "preview": c[c.index(">") + 1:body].strip()})
    return out


def card_html(c):
    """One card. c needs href, title, medium, date, text (HTML), alt and image."""
    size = "" if c["image"].endswith((".gif", ".svg")) else ' width="600" height="402"'
    return ("""    <a class="cart-card" href="%s">
      <div class="preview"><img src="%s" alt="%s"%s loading="lazy" decoding="async" /></div>
      <div class="body">
        <h3>%s <span class="media-tag %s">%s</span></h3>
        <div class="date">%s</div>
        <p>%s</p>
      </div>
    </a>""" % (c["href"], c["image"], html.escape(html.unescape(c["alt"])), size, c["title"], c["medium"], TAGS[c["medium"]], c["date"], c["text"]))


def between(page, name, body):
    """Replace what stands between <!-- name --> and <!-- /name -->."""
    a, b = "<!-- %s -->" % name, "<!-- /%s -->" % name
    if page.count(a) != 1 or page.count(b) != 1:
        sys.exit("studio: index.html has lost its %s marker" % a)
    return page[:page.index(a) + len(a)] + "\n" + body + "\n    " + page[page.index(b):]


def best_image(slug):
    for name in ("media/%s/preview.webp" % slug, "media/%s/preview.png" % slug, "media/%s.png" % slug):
        if os.path.exists(os.path.join(ROOT, name)):
            return name
    return "assets/thumbs/%s.webp" % slug


def slug_of(href):
    return href.split("/")[0] if href.endswith("/index.html") else os.path.splitext(os.path.basename(href))[0]


def newest(page, found, lead=None):
    """Newest first. On the same day the piece just shipped leads, or else the one already in the hero; then the later star."""
    now = re.search(r'<a class="hero" href="([^"]+)"', page)
    lead = 'href="%s"' % (lead or (now.group(1) if now else "nothing"))
    star = {s["href"]: s["n"] for s in read_sky()}
    out = []
    for date, order, medium, c in sorted(found, key=lambda f: (f[0], lead in f[3], star.get(re.search(r'href="([^"]+)"', f[3]).group(1), 0), f[1]), reverse=True):
        href = re.search(r'href="([^"]+)"', c).group(1)
        out.append({"href": href, "slug": slug_of(href),
                    "title": re.sub(r"\s*<span.*", "", re.search(r"<h3>(.*?)</h3>", c, re.S).group(1), flags=re.S), "medium": medium, "date": date,
                    "text": re.search(r"<p>(.*?)</p>", c, re.S).group(1), "alt": (re.search(r'alt="([^"]*)"', c) or [0, ""])[1]})
    return out


def rebuild(page, lead=None):
    """Every number and every repeated card on the landing page, worked out from the cards."""
    found, seen = [], {}
    for sid, name, tag, what in SECTIONS:
        m = re.search(r'<section class="room" id="%s">.*?</section>' % sid, page, re.S)
        if not m:
            sys.exit("studio: index.html has lost its %s section" % sid)
        block, items = m.group(0), re.findall(r'<a class="cart-card".*?</a>', m.group(0), re.S)
        seen[sid] = len(items)
        page = page.replace(block, re.sub(r'<span class="count">.*?</span>', '<span class="count">%d &middot; %s</span>' % (len(items), what), block, count=1))
        found += [(re.search(r'class="date">([\d-]{10})', c).group(1), -k, sid, c) for k, c in enumerate(items)]
    page = between(page, "nav", '    <nav class="rooms" aria-label="Rooms">\n' + "\n".join(
        '      <a href="#%s">%s <span>%d</span></a>' % (sid, name, seen[sid]) for sid, name, _, _ in SECTIONS if seen[sid]) + "\n    </nav>")
    last = newest(page, found, lead)
    top = last[0]
    page = between(page, "hero", """    <a class="hero" href="%s">
      <div class="hero-preview"><img src="%s" alt="%s" /></div>
      <div class="hero-body">
        <h2>%s</h2>
        <div class="hero-subtitle"><span class="latest-badge">latest</span> %s <span class="media-tag %s">%s</span></div>
        <p>%s</p>
        <span class="hero-cta">open the piece &rarr;</span>
      </div>
    </a>""" % (top["href"], best_image(top["slug"]), top["alt"], top["title"], top["date"], top["medium"], TAGS[top["medium"]], top["text"]))
    page = between(page, "lately", '    <div class="lately">\n' + "\n".join(
        '      <a href="%s"><img src="assets/thumbs/%s.webp" alt="" width="600" height="402" loading="lazy" decoding="async" /><b>%s</b><span>%s</span></a>' % (
            c["href"], c["slug"], c["title"], TAGS[c["medium"]]) for c in last[1:7]) + "\n    </div>")
    _, deck = read_deck()
    drawn = sum(1 for c in deck if c.get("made"))
    page = between(page, "deck", '    <p class="room-note">%d more are waiting for their pictures. Hear them all in <a href="deck.html">the deck</a> &rarr;</p>' % (len(deck) - drawn))
    page = re.sub(r"\d+ pieces across \d+ mediums", "%d pieces across %d mediums" % (len(found), sum(1 for n in seen.values() if n)), page)
    return page, len(found)


# ---------------------------------------------------------------- the sky

SKY_HEAD = "// Written by scripts/studio.py sky. One line per piece, oldest first; pieces are only ever added.\nwindow.SKY = [\n"
NOTES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]
CELL = (300, 201)

# Runs in the browser: cut the contact sheet into thumbnails and measure each one.
MEASURE = """<!doctype html><script>
(async () => {
  const img = new Image(); img.src = '/__file/x'; await img.decode();
  const n = %d, cols = %d, w = img.naturalWidth / cols, h = w * %d / %d, out = [];
  for (let k = 0; k < n; k++) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, -(k %% cols) * w, -Math.floor(k / cols) * h);
    const s = document.createElement('canvas'); s.width = 150; s.height = 100;
    const g = s.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, 150, 100);
    const d = g.getImageData(0, 0, 150, 100).data, lab = [], tally = {};
    const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
    for (let i = 0; i < d.length; i += 4) {
      const r = lin(d[i]), q = lin(d[i + 1]), b = lin(d[i + 2]);
      const l = Math.cbrt(.4122214708 * r + .5363325363 * q + .0514459945 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * q + .1073969566 * b), t = Math.cbrt(.0883024619 * r + .2817188376 * q + .6299787005 * b);
      const L = .2104542553 * l + .793617785 * m - .0040720468 * t, A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * t, B = .0259040371 * l + .7827717662 * m - .808675766 * t;
      const key = [Math.round(L * 12), Math.round(A * 30), Math.round(B * 30)]; tally[key] = (tally[key] || 0) + 1;
      lab.push([L, A, B, key]);
    }
    // The commonest colour is the ground. The accent is what stands on it.
    const ground = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0].split(',').map(Number), bins = new Float64Array(36);
    let sum = 0, L1 = 0, L2 = 0;
    lab.forEach(p => {
      const chroma = Math.hypot(p[1], p[2]), far = Math.abs(p[3][0] - ground[0]) + Math.abs(p[3][1] - ground[1]) + Math.abs(p[3][2] - ground[2]);
      p.w = chroma > .035 ? Math.pow(chroma, 1.5) * (far <= 1 ? .08 : 1) : 0; p.h = (Math.atan2(p[2], p[1]) * 180 / Math.PI + 360) %% 360;
      bins[Math.floor(p.h / 10) %% 36] += p.w; sum += p.w; L1 += p[0]; L2 += p[0] * p[0];
    });
    let peak = 0, best = -1;
    for (let i = 0; i < 36; i++) { const v = bins[(i + 35) %% 36] + bins[i] + bins[(i + 1) %% 36]; if (v > best) { best = v; peak = i; } }
    let x = 0, y = 0;
    lab.forEach(p => { const off = Math.abs((p.h - peak * 10 - 5 + 540) %% 360 - 180); if (off <= 20) { x += Math.cos(p.h * Math.PI / 180) * p.w; y += Math.sin(p.h * Math.PI / 180) * p.w; } });
    const mean = L1 / lab.length;
    out.push({ thumb: c.toDataURL('image/webp', .8), hue: (Math.atan2(y, x) * 180 / Math.PI + 360) %% 360, colour: 1000 * sum / lab.length, light: mean, contrast: Math.sqrt(L2 / lab.length - mean * mean) });
  }
  fetch('/__studio', { method: 'POST', body: JSON.stringify(out) });
})();
</script>"""


def source(slug, medium):
    """The file a piece's picture is made from: its thumbnail if there is one, else its own work."""
    if os.path.exists(os.path.join(ROOT, "assets/thumbs", slug + ".webp")):
        return "assets/thumbs/%s.webp" % slug
    tries = ["%s/images/*.jpg"] if medium == "carousel" else ["media/%s.txt", "media/%s/*.txt"] if medium == "ascii" else []
    for name in tries + ["media/%s/preview.webp", "media/%s/preview.png", "media/%s.png", "media/%s/preview.gif", "media/%s.svg", "media/%s/*.svg", "%s/images/*.jpg"]:
        found = sorted(glob.glob(os.path.join(ROOT, name % slug)))
        if found:
            return os.path.relpath(found[0], ROOT)
    return None


def photograph(batch):
    """Thumbnails and colours for a handful of cards."""
    cols, rows, cells = 6, math.ceil(len(batch) / 6), []
    for c in batch:
        src = source(c["slug"], c["medium"])
        if not src:
            print("sky: %s has no picture yet (media/%s/preview.png)" % (c["title"], c["slug"]))
            return []
        if src.endswith(".txt"):  # the whole text, as large as it fits
            lines = read(src).rstrip("\n").split("\n")
            size = min(286 / (0.602 * max(1, max(map(len, lines)))), 187 / (1.12 * len(lines)))
            cells.append('<div class="cell"><pre style="font-size:%.3fpx">%s</pre></div>' % (size, html.escape("\n".join(lines))))
        else:
            kind = "whole" if src.endswith(".svg") else "pixels" if src.endswith(".gif") else ""
            cells.append('<div class="cell"><img class="%s" src="/%s"></div>' % (kind, src))
    page = ("<!doctype html><meta charset=utf-8><style>*{margin:0;padding:0}html,body{background:#000}"
            "body{display:grid;grid-template-columns:repeat(%d,%dpx);grid-auto-rows:%dpx}"
            ".cell{overflow:hidden;width:%dpx;height:%dpx;background:#000;display:flex;align-items:center;justify-content:center}"
            "img{width:100%%;height:100%%;object-fit:cover}img.whole{object-fit:contain}img.pixels{image-rendering:pixelated}"
            "pre{font-family:'JetBrains Mono','DejaVu Sans Mono',monospace;line-height:1.12;color:#e8e8ff}</style>" % (cols, CELL[0], CELL[1], CELL[0], CELL[1]) + "".join(cells))
    sheet = tempfile.mktemp(suffix=".png")
    try:
        if not shoot("__sheet", sheet, "%d,%d" % (cols * CELL[0], rows * CELL[1]), 2, {"/__sheet": page}, 5000)[0]:
            return []
        r, errors = visit("__measure", 60, extra=sheet, pages={"/__measure": MEASURE % (len(batch), cols, CELL[1], CELL[0])})
        for e in errors:
            print("page error:", e)
        return r or []
    finally:
        if os.path.exists(sheet):
            os.remove(sheet)


def read_sky():
    if not os.path.exists(os.path.join(ROOT, "assets/sky.js")):
        return []
    return json.loads("[" + read("assets/sky.js").split("[\n", 1)[1].rsplit("]", 1)[0].rstrip().rstrip(",") + "]")


def write_sky(stars):
    write("assets/sky.js", SKY_HEAD + ",\n".join(json.dumps(s, ensure_ascii=False) for s in stars) + "\n];\n")


def chord_of(m):
    """What a picture sounds like. Colour is the key, light is the mode, contrast is how much it says."""
    if m["colour"] < 1.2:
        return {"root": None, "mode": "open"}
    return {"root": FIFTHS[round((m["hue"] - 25) / 30) % 12], "mode": "major" if m["light"] >= 0.36 else "minor"}


def settle(stars, moving):
    """Nudge new stars off the old ones, inside their own ring and near their own colour."""
    bands = {"major": (0.71, 0.965), "minor": (0.335, 0.625), "open": (0.0, 0.272)}
    for s in moving:
        lo, hi = bands[s["mode"]]
        if s["mode"] == "open":
            k = s["n"] * 2.39996
            s["a"], s["r"], s["home"] = k, hi * math.sqrt(((s["n"] * 7) % 53 + 0.5) / 53), None
        else:
            s["home"] = math.radians(s["hue"] - 25)
            s["a"], s["r"] = s["home"], lo + (hi - lo) * (0.15 + 0.7 * ((s["n"] * 0.618) % 1))
        s["x"], s["y"] = s["r"] * math.sin(s["a"]), -s["r"] * math.cos(s["a"])
    for step in range(500):
        for s in moving:
            px = py = 0.0
            for o in stars:
                if o is s:
                    continue
                dx, dy = s["x"] - o["x"], s["y"] - o["y"]
                d = math.hypot(dx, dy) or 1e-6
                if d < 0.078:
                    px += dx / d * (0.078 - d) * 0.5; py += dy / d * (0.078 - d) * 0.5
            x, y = s["x"] + px, s["y"] + py
            r, a = math.hypot(x, y), math.atan2(x, -y)
            lo, hi = bands[s["mode"]]
            r = min(hi, max(lo, r))
            if s["home"] is not None:
                off = (a - s["home"] + math.pi) % (2 * math.pi) - math.pi
                a = s["home"] + max(-0.33, min(0.33, off * 0.995))
            s["x"], s["y"] = r * math.sin(a), -r * math.cos(a)


def sky(args):
    old = [] if "--all" in args else read_sky()
    known, everything = {s["slug"] for s in old}, cards()
    fresh = [c for c in everything if c["slug"] not in known]
    names = {c["slug"]: c for c in everything}
    for s in old:  # a star keeps its place and its key; its name follows the card
        if s["slug"] in names:
            s.update({k: names[s["slug"]][k] for k in ("href", "title", "medium", "date")})
    order = {c["slug"]: i for i, c in enumerate(everything)}
    fresh.sort(key=lambda c: (c["date"], -order[c["slug"]]))
    if not fresh:
        write_sky(old)
        print("sky: nothing new under it; %d stars" % len(old))
        return 0
    batches = [fresh[i:i + 24] for i in range(0, len(fresh), 24)]
    with ThreadPoolExecutor(2) as pool:
        measured = [m for part in pool.map(photograph, batches) for m in part]
    if len(measured) != len(fresh):
        print("sky: only %d of %d pieces could be photographed; nothing written" % (len(measured), len(fresh)))
        return 1
    os.makedirs(os.path.join(ROOT, "assets/thumbs"), exist_ok=True)
    first, new = max([s["n"] for s in old] or [0]) + 1, []
    for i, (c, m) in enumerate(zip(fresh, measured)):
        thumb = os.path.join(ROOT, "assets/thumbs", c["slug"] + ".webp")
        if not os.path.exists(thumb):  # one that exists was the source; saving it again would only blur it
            with open(thumb, "wb") as f:
                f.write(base64.b64decode(m["thumb"].split(",", 1)[1]))
        s = {"n": first + i, "slug": c["slug"], "href": c["href"], "title": c["title"], "medium": c["medium"], "date": c["date"],
             "size": 1 if m["contrast"] < 0.115 else 3 if m["contrast"] > 0.19 else 2, "hue": round(m["hue"]),
             "light": round(m["light"], 2), "colour": round(m["colour"], 1)}
        s.update(chord_of(m)); new.append(s)
    settle(old + new, new)
    keep = ("n", "slug", "href", "title", "medium", "date", "root", "mode", "size", "hue", "light", "colour", "x", "y")
    for s in new:
        s["x"], s["y"] = round(s["x"], 4), round(s["y"], 4)
    stars = old + [{k: s[k] for k in keep} for s in new]
    write_sky(stars)
    if len(new) <= 6:
        for s in new:
            print("sky: %s is star %d, %s" % (s["title"], s["n"], "open (no key of its own)" if s["root"] is None else NOTES[s["root"]] + " " + s["mode"]))
    else:
        print("sky: %d stars, %d new" % (len(stars), len(new)))
    return 0


# ---------------------------------------------------------------- the deck

def read_deck():
    head, body = read("assets/deck.js").split("window.DECK = [\n", 1)
    return head, json.loads("[" + body.rsplit("\n];", 1)[0] + "]")


def write_deck(head, deck):
    write("assets/deck.js", head + "window.DECK = [\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in deck) + "\n];\n")


# ---------------------------------------------------------------- what to make today

EVERY = 3  # at least one progression in every three pieces
OTHERS = ("svg", "ascii", "tic80", "canvas", "carousel")
HUES = ["red", "orange", "amber", "yellow-green", "green", "teal", "cyan", "sky blue", "blue", "violet", "magenta", "pink"]  # one for each of FIFTHS
SUBJECTS = {
    "night and dusk": r"night|dusk|midnight|evening|\bdark", "water": r"water|\bsea\b|ocean|lake|river|\brain|tide|harbou?r|wave", "lamps and lit windows": r"lamp|lantern|candle|window|lighthouse|neon|streetlight",
    "sky, sun and stars": r"\bstar|moon|\bsky|sunset|sunrise|horizon|aurora", "roads and bridges": r"\broad|bridge|highway|railway|\btrain", "machines": r"machine|engine|\bsaw|grinder|radio|computer|clock",
    "people": r"person|people|\bman\b|woman|child|\bface|\bhands?\b|walker|someone", "animals": r"\bdog|\bcats?\b|\bbird|\bfish|\bcow|horse|insect|moth|\bfox|whale", "food": r"bread|kitchen|coffee|\btea\b|fruit|\begg|soup|\bcake|table laid",
    "clothes": r"\bcoat|\bshoe|glove|\bhat\b|\bsock|shirt|button|zip", "toys and games": r"\btoy|\bgame|balloon|\bkite|puppet|marble|jigsaw|playground", "rooms in daylight": r"classroom|laundry|\bsink|sofa|breakfast|hallway|staircase",
}


def git(*args, check=True):
    r = subprocess.run(["git", "-C", ROOT] + list(args), stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out = r.stdout.decode("utf-8", "replace").rstrip()
    if check and r.returncode:
        sys.exit("studio: git %s said: %s" % (" ".join(args[:2]), out[-700:]))
    return out if check else (r.returncode, out)


def today():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")


def newest_first():
    listed, star = cards(), {s["slug"]: s["n"] for s in read_sky()}
    return sorted(listed, key=lambda c: (c["date"], star.get(c["slug"], 0), -listed.index(c)), reverse=True)


def changed_files():
    return [(l[:2].strip(), l[3:].strip('"')) for l in git("status", "--porcelain", "-uall").splitlines()]


def unfinished():
    """Pieces that are in the tree but have never been committed."""
    found = []
    for state, name in changed_files():
        m = re.match(r"pieces/([\w-]+)\.html$|([\w-]+)/index\.html$", name)
        if state == "??" and m and not (m.group(1) or "").startswith("_"):
            found.append(m.group(1) or m.group(2))
    return found


def parked():
    out = git("for-each-ref", "--format=%(refname:short)|%(subject)", "refs/heads/wip")
    return [l.split("|", 1) for l in out.splitlines() if l]


def medium_today(pieces):
    """A progression at least every third piece; otherwise whatever has waited longest."""
    since = next((i for i, c in enumerate(pieces) if c["medium"] == "progression"), len(pieces))
    last = {m: next((c["date"] for c in pieces if c["medium"] == m), "0000") for m in OTHERS}
    idle = sorted(OTHERS, key=lambda m: last[m])
    if since >= EVERY - 1:
        return "progression", "the last %d pieces were something else" % since if since < len(pieces) else "there has never been one", idle[0]
    return idle[0], "the last one was %s, longer ago than any other medium" % last[idle[0]], idle[1]


def deal(day, pieces):
    """Three cards nobody has drawn yet, from three different suits."""
    _, deck = read_deck()
    left, dice, hand = [c for c in deck if not c.get("made")], random.Random(day), []
    dice.shuffle(left)
    for c in left:
        if len(hand) < 3 and c["suit"] not in [h["suit"] for h in hand]:
            hand.append(c)
    return hand, len(left), len(deck)


def chart_text(c):
    return c["chart"] if isinstance(c["chart"], str) else " | ".join(x["chord"] for x in c["chart"])


def brief(args):
    pieces, day = newest_first(), today()
    say = print
    say("STUDIO BRIEF %s. %d pieces so far; the newest is %s (%s)." % (day, len(pieces), pieces[0]["title"], pieces[0]["date"]))

    waiting, dirty = unfinished(), changed_files()
    code, ahead = git("rev-list", "--count", "origin/main..main", check=False)
    if not code and ahead not in ("", "0"):
        say("\nNOT ON GITHUB YET: %s finished commit%s. Run exactly this, by itself:\n  %s\n  If it is refused, leave it: nothing is lost, and %s with the next push. It is not today's work; go on." % (
            ahead, "" if ahead == "1" else "s", push_command(), "it goes up" if ahead == "1" else "they go up"))
    if dirty:
        say("\nFIRST: there is unfinished work in the tree. Finish it before anything new.")
        for slug in waiting:
            say("  %s was made and never shipped. Look at it, fix only what is broken, then: python3 scripts/studio.py ship %s --why \"...\"" % (slug, slug))
        if not waiting:
            say("  Changed: %s" % ", ".join(n for _, n in dirty[:8]))
            say("  Read the diff. If it is good: python3 scripts/studio.py ship --polish \"what it does\"")
        say("  If it cannot be saved in 40 turns: python3 scripts/studio.py park \"why\". Never leave it lying, never delete it.")
        say("  That is today's work. One piece a day: when it is shipped, stop. What follows is for the next session.")
    here = {c["slug"] for c in pieces} | set(waiting)
    for name, why in [b for b in parked() if not any(b[0].endswith("-" + slug) for slug in here)][:4]:
        say("PARKED: %s (%s). To take it up again: python3 scripts/studio.py unpark %s" % (name, why, name))

    if datetime.datetime.now(datetime.timezone.utc).weekday() == 0:  # Mondays: do the borrowed songs still play?
        songs(["--quiet"])
    medium, why, other = medium_today(pieces)
    say("\nMEDIUM TODAY: %s, because %s. If it is going nowhere by turn 40, change to %s." % (TAGS[medium], why, TAGS[other]))
    if medium == "progression":
        hand, left, total = deal(day, pieces)
        say("Three cards from the deck (%d of %d not drawn yet). Take the one you can already see as a picture:" % (left, total))
        for c in hand:
            say("  %s = \"%s\", %s, %s\n    does: %s\n    same shape in the world: %s\n    everyone draws: %s Do not." % (c["id"], c["name"], c["key"], chart_text(c), c["does"], c["see"], c["trap"]))
        say("  Start with: python3 scripts/studio.py new progression YOUR-SLUG CARD-ID   (it already plays)")
        say("  The picture must move because the harmony moves. If you could swap in another progression and nothing would look wrong, it is wallpaper.")

    stars = read_sky()
    have = {(s["root"], s["mode"]) for s in stars if s["root"] is not None}
    bright = [k for k in range(12) if (FIFTHS[k], "major") not in have]
    lately = sorted(stars, key=lambda s: s["n"])[-30:]
    dark = sum(1 for s in lately if s["light"] < 0.36)
    say("\nCOLOUR: %d of the last %d pictures are dark." % (dark, len(lately)) + (" Make this one light, on a pale or coloured ground, unless the idea dies in daylight." if dark > len(lately) / 2 else ""))
    if bright:
        say("  Never made here: a bright picture that is mostly %s." % ", ".join(HUES[k] for k in bright))
    words = {name: [sum(1 for c in some if re.search(rx, c["title"] + " " + c["text"], re.I)) for some in (pieces[:40], pieces)] for name, rx in SUBJECTS.items()}
    order = sorted(words, key=lambda n: words[n][0], reverse=True)
    say("SUBJECT: worn out in the last 40 pieces: %s." % ", ".join("%s (%d)" % (n, words[n][0]) for n in order[:4]))
    say("  Hardly touched in all %d: %s." % (len(pieces), ", ".join("%s (%d)" % (n, words[n][1]) for n in sorted(words, key=lambda n: words[n][1])[:5])))
    say("  Newest twelve, so you do not repeat one: %s." % "; ".join(c["title"] for c in pieces[:12]))

    say("""
HOW THE DAY GOES (you have 150 turns; spend them on the picture)
  to turn 90   make it. Look early and often: python3 scripts/studio.py look PAGE
               %s
  by turn 110  hang it on the wall: python3 scripts/studio.py wall SLUG. If it could be one of its neighbours, change something large.
  by turn 120  ship it: python3 scripts/studio.py ship SLUG --why "one line". That does the card, front page, counts, sky, checks and commit, and prints the push.
  at turn 130  if it is not shippable: python3 scripts/studio.py park "why". A parked piece is not a failure; a dirty tree is.""" % (
        "You cannot hear it, so: python3 scripts/studio.py ear PAGE. Fix every FAIL." if medium == "progression" else "One idea, made well. Cut the second idea."))
    return 0


# ---------------------------------------------------------------- starting a page

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/png" href="../favicon.png" />
<title>@TITLE@ — Cass Studio</title>
<meta name="description" content="TODO two sentences: what you see, and what is true about it. This is also the text on its card." />
<link rel="stylesheet" href="../assets/style.css" />@HEAD@
</head>
<body>
<main>
  <p><a href="../index.html" style="color:var(--accent-cyan)">&larr; gallery</a></p>
  <h2>@TITLE@ <span class="media-tag @MEDIUM@">@TAG@</span></h2>
  <div class="meta">@DATE@</div>

@STAGE@

  <p>TODO what it is, in plain words. Two or three short paragraphs at most.</p>

  <h3>Notes from Cass</h3>
  <p>TODO the one thing this piece taught you, and what went wrong first.</p>
</main>@SCRIPT@
</body>
</html>
"""

PROGRESSION = """
<script src="../assets/progression.js"></script>
<script>
(function () {
  const song = Progression({
@SETUP@
  });

  // draw() runs every frame. g is a 2D context already scaled for the screen. s says where the music is:
  //   s.W s.H          size in pixels (it is wide on a desk and narrow on a phone: lay out from these)
  //   s.index s.seg    which chord, and its cell: s.seg.notes (midi, low to high), s.seg.numeral, s.seg.role
  //                    role is home, near, away, pull (wants to resolve) or borrowed
  //   s.inside s.progress   beats into this chord, and the same as 0..1
  //   s.voices[i]      .midi glides from .from to .to at each change; .move is how far it went (0 = it stayed)
  //   s.notes          what is sounding: midi, age (beats since it was struck), held, part (chord, bass, lead)
  //   s.next s.tension s.level s.playing s.reduced (visitor asked for less motion)
  // Progression.colour(pitch, lightness 0..1, strength 0..0.2) gives every pitch its own colour.
  function draw(g, s) {
    const W = s.W, H = s.H, X = i => W * (i + 1) / (s.voices.length + 1), Y = m => H * (1 - (m - 48) / 36);
    g.fillStyle = Progression.colour(s.chord ? s.chord.root : 0, .93, .04); g.fillRect(0, 0, W, H);
    // TODO this only shows that it works: one ball per voice, height is pitch. Replace all of it with the picture.
    s.voices.forEach((v, i) => {
      const hit = s.notes.filter(n => n.voice === i).reduce((a, n) => Math.max(a, 1 - n.age), 0);
      g.fillStyle = Progression.colour(v.to, .62, .15); g.beginPath(); g.arc(X(i), Y(v.midi), 18 + 14 * Math.max(0, hit), 0, 7); g.fill();
    });
  }

  song.mount('#stage', { draw, label: 'the progression', invite: 'play' });
})();
</script>"""

CANVAS = """
<script>
(function () {
  const canvas = document.getElementById('stage'), g = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, seen = true, last = 0, clock = 0;
  function size() { const d = Math.min(devicePixelRatio || 1, 2); W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); draw(clock); }

  function draw(t) { // t is seconds; the same t must always give the same picture, so it can be photographed
    g.fillStyle = '#f4ebd7'; g.fillRect(0, 0, W, H);
    // TODO the picture
    g.fillStyle = '#c8362c'; g.beginPath(); g.arc(W / 2 + Math.cos(t) * W * .2, H / 2, 24, 0, 7); g.fill();
  }

  function frame(now) { const step = Math.min(.05, (now - last) / 1000); last = now; if (seen && !document.hidden) { clock += step; draw(clock); } requestAnimationFrame(frame); }
  new ResizeObserver(size).observe(canvas); size();
  if (calm) { clock = 4; draw(clock); } else { new IntersectionObserver(e => { seen = e[0].isIntersecting; }).observe(canvas); requestAnimationFrame(frame); }
})();
</script>"""


def new(args):
    if len(args) < 2 or args[0] not in ("progression", "canvas", "svg", "ascii"):
        sys.exit("studio: new progression|canvas|svg|ascii SLUG [CARD]   (carts and carousels: see the skill)")
    medium, slug, name = args[0], args[1], "pieces/%s.html" % args[1]
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        sys.exit("studio: a slug is small letters, digits and hyphens")
    if os.path.exists(os.path.join(ROOT, name)) or slug in [c["slug"] for c in cards()]:
        sys.exit("studio: there is already a %s" % slug)
    title = " ".join(w if w in ("a", "an", "the", "of", "in", "on", "at", "to", "and") and i else w.capitalize() for i, w in enumerate(slug.split("-")))
    head, script, card = "", "", None
    if medium == "progression":
        _, deck = read_deck()
        card = next((c for c in deck if len(args) > 2 and c["id"] == args[2]), None)
        if len(args) > 2 and not card:
            sys.exit("studio: no card called %s. The ids are in assets/deck.js" % args[2])
        c = card or {"key": "C major", "tempo": 80, "chart": "C | Am | F | G", "voice": "felt", "pattern": "wave", "bass": "root", "space": "room"}
        setup = ["    %s: %s" % (k, json.dumps(c[k], ensure_ascii=False)) for k in ("key", "tempo", "chart", "voice", "pattern", "bass", "space", "voices", "register", "swing", "voicings") if c.get(k) is not None]
        script = PROGRESSION.replace("@SETUP@", ",\n".join(setup))
        head = ('\n<meta name="card" content="%s" />' % card["id"] if card else "") + "\n<style>\n  #stage { --pg-ground: #f4ebd7; --pg-play: #2a2638; --pg-play-ink: #fff; --pg-accent: #ffa07a; --pg-aspect: 16/10; }\n  @media (max-width: 640px) { #stage { --pg-aspect: 4/5; } }\n</style>"
        stage = '  <div id="stage"></div>'
    elif medium == "canvas":
        script, stage = CANVAS, '  <canvas id="stage" role="img" aria-label="TODO what it shows" style="display:block;width:100%;aspect-ratio:16/10;border-radius:6px;margin:18px 0"></canvas>'
    elif medium == "svg":
        stage = '  <p style="text-align:center;margin:24px 0"><img src="../media/%s.svg" alt="TODO what it shows" style="width:min(100%%,560px);height:auto" /></p>' % slug
    else:
        stage = '  <div class="ascii-block"><!-- media/%s.txt: ship copies the text in here --></div>' % slug
    page = PAGE
    for key, value in (("HEAD", head), ("SCRIPT", script), ("STAGE", stage), ("TITLE", title), ("MEDIUM", medium), ("TAG", TAGS[medium]), ("DATE", today())):
        page = page.replace("@%s@" % key, value)
    write(name, page)
    print("wrote %s%s" % (name, ', dealt "%s"' % card["name"] if card else ""))
    if medium == "progression":
        print("It plays already. Write draw(), then: studio.py look %s, studio.py ear %s, studio.py still %s BEAT" % (name, name, name))
    elif medium == "canvas":
        print("Save one good frame as media/%s/preview.png (studio.py look prints where its photographs are)." % slug)
    else:
        print("Draw media/%s.%s" % (slug, "svg" if medium == "svg" else "txt"))
    return 0


# ---------------------------------------------------------------- looking

def page_of(name):
    for path in (name, "pieces/%s.html" % name, "%s/index.html" % name):
        if path.endswith(".html") and os.path.exists(os.path.join(ROOT, path)):
            return path
    sys.exit("studio: no page called %s" % name)


COUNTED = re.compile(r"\b(?:\d[\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|twenty|"
                     r"thirty|forty|fifty|sixty|hundred|half|twice|first|only)\b", re.I)


def claims(page):
    """The sentences of a page that can be counted, and so can be wrong."""
    body = re.sub(r"(?s)<(script|style|noscript)\b.*?</\1>", " ", read(page))
    words = [plain(p) for p in re.findall(r"(?s)<(?:p|li)\b(?![^>]*class=\"meta\")[^>]*>(.*?)</(?:p|li)>", body)]
    return [s for w in words for s in re.split(r"(?<=[.!?])\s+(?=[A-Z])", w) if COUNTED.search(s)]


def look(args):
    page, wait = page_of(args[0]), int(float(args[1]) * 1000) if len(args) > 1 else 3000
    os.makedirs(OUT, exist_ok=True)
    name = os.path.splitext(page)[0].replace("/", "-")
    sizes = [("phone", "390,844", 2), ("desk", "1200,900", 1)]

    def one(size):
        out = os.path.join(OUT, "%s-%s.png" % (name, size[0]))
        if os.path.exists(out):
            os.remove(out)
        return size[0], out, shoot(page + "?look", out, size[1], size[2], wait=max(wait, 1500))
    with ThreadPoolExecutor(2) as pool:
        found = list(pool.map(one, sizes))
    bad = 0
    for size, out, (worked, r, errors) in found:
        print("%-5s %s" % (size, out if worked else "no picture"))
        if r and r["over"] > 0:
            print("  FAIL  scrolls sideways by %d px: %s" % (r["over"], ", ".join(r["wide"]))); bad += 1
        for src in (r or {}).get("broken", []):
            print("  FAIL  picture missing: %s" % src); bad += 1
        for e in errors:
            print("  FAIL  %s" % e); bad += 1
        bad += not worked
    if not bad:
        print("no errors, nothing off the edge")
    said = [] if "TODO" in read(page) else claims(page)
    if said:
        print("It says these. Count each one again, in the page or on your fingers:")
        for s in said[:9]:
            print("  - " + (s if len(s) < 190 else s[:187] + "..."))
    return 1 if bad else 0


def wall(args):
    slug = os.path.splitext(os.path.basename(args[0]))[0]
    page = page_of(slug if not args[0].endswith("index.html") else args[0])
    medium = medium_of(page)
    stars = [s for s in read_sky() if s["slug"] != slug]
    got = photograph([{"slug": slug, "medium": medium, "title": slug}])
    if not got:
        return 1
    m = got[0]
    apart = lambda s: 2.2 * abs(s["light"] - m["light"]) + min(1, abs(s["colour"] - m["colour"]) / 30) + (abs((s["hue"] - m["hue"] + 180) % 360 - 180) / 90 if min(s["colour"], m["colour"]) > 1.2 else 0)
    alike = sorted(stars, key=apart)[:3]
    newest = sorted(stars, key=lambda s: s["n"], reverse=True)[:23]
    cells = ['<img src="/assets/thumbs/%s.webp">' % s["slug"] for s in newest]
    cells.insert(8, '<img class="new" src="%s">' % m["thumb"])
    html_ = ("<!doctype html><meta charset=utf-8><style>*{margin:0}body{background:#2b2b30;display:grid;grid-template-columns:repeat(6,1fr);gap:14px;padding:20px}"
             "img{width:100%;display:block}.new{outline:5px solid #ff3366;outline-offset:3px}</style>" + "".join(cells))
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, slug + "-wall.png")
    shoot("__wall", out, "1240,640", 1, {"/__wall": html_}, 4000)
    print("the wall:", out, "(yours is framed in red)")
    chord = chord_of(m)
    print("it is %s, and would hang in the sky as %s" % ("light" if m["light"] >= 0.36 else "dark", "a grey star" if chord["root"] is None else "%s %s, %s" % (NOTES[chord["root"]], chord["mode"], HUES[FIFTHS.index(chord["root"])])))
    print("closest in colour and light: " + "; ".join("%s (%s)" % (s["title"], TAGS[s["medium"]]) for s in alike))
    print("Now look at it. From across a room, is it its own thing?")
    return 0


# ---------------------------------------------------------------- shipping

LIVE = "https://juan-gonzalez.org/cass-gallery/"
SIGNED = "Co-authored-by: Cass <hermes@localhost>\nGenerated-by: Hermes Agent (Cass) — AI agent running on droplet"
PLACES = re.compile(r"^(pieces|media|assets|scripts|\.github)/|^[\w-]+/(index\.html|images/[^/]+|audio/[^/]+|[^/]+\.(jpg|jpeg|png|webp|m4a|mp3|json|css|js))$|^[\w.-]+\.(html|md|py|ico|png|txt|xml)$|^\.gitignore$")


def medium_of(page):
    m = re.search(r'media-tag ([a-z0-9]+)', read(page))
    if m and m.group(1) in MEDIA:
        return m.group(1)
    return "carousel" if page.endswith("/index.html") else "tic80" if "TIC-80" in read(page) else None


def card_image(slug, medium):
    moving = "media/%s/preview.gif" % slug
    if medium == "tic80" and os.path.exists(os.path.join(ROOT, moving)):
        return moving
    drawing = "media/%s.svg" % slug
    if medium == "svg" and os.path.exists(os.path.join(ROOT, drawing)) and os.path.getsize(os.path.join(ROOT, drawing)) < 80000:
        return drawing
    return "assets/thumbs/%s.webp" % slug


def objections(page, slug, medium):
    """Everything about a page that should stop it going out."""
    text, out = read(page), []
    for what, rx in (("a TODO is still in it", r"\bTODO\b"), ("it loads something from another site", r'<(?:script|link|img|audio|iframe)[^>]+(?:src|href)="(?:https?:)?//'),
                     ("a link starts with / and will break under /cass-gallery/", r'(?:href|src)="/(?!/)')):
        if re.search(rx, text):
            out.append(what)
    for what, rx in (("no <title>", r"<title>[^<]+</title>"), ("no description", r'<meta name="description" content="[^"]{20,}"'), ("no viewport, so phones will shrink it", r'name="viewport"')):
        if not re.search(rx, text):
            out.append(what)
    if not source(slug, medium):
        out.append("no picture for its card (media/%s/preview.png)" % slug)
    return out


def ship(args):
    p = argparse.ArgumentParser(prog="studio.py ship")
    p.add_argument("slug", nargs="?")
    p.add_argument("--why", help="one line: what is worth knowing about it")
    p.add_argument("--polish", help="what changed, when it is not a new piece")
    p.add_argument("--title"); p.add_argument("--text", help="card text; the page's description if left out"); p.add_argument("--alt", help="what the picture shows")
    p.add_argument("--medium", choices=MEDIA); p.add_argument("--card", help="deck card it came from"); p.add_argument("--body", help="a file with more for the commit message")
    p.add_argument("--local", action="store_true", help="do everything except commit")
    a = p.parse_args(args)
    if bool(a.slug) == bool(a.polish):
        sys.exit("studio: ship SLUG --why \"...\"  or  ship --polish \"...\"")
    if not a.local and git("rev-parse", "--abbrev-ref", "HEAD") != "main":
        sys.exit("studio: this is not main")

    if a.slug:
        slug = os.path.splitext(os.path.basename(a.slug.replace("/index.html", "")))[0]
        page = page_of(slug)
        text = read(page)
        if slug not in [c["slug"] for c in cards()]:  # a piece carries the date it ships, however long it lay about
            dated = re.sub(r'(<(?:div|p) class="meta"[^>]*>\s*)\d{4}-\d\d-\d\d', lambda m: m.group(1) + today(), text, count=1)
            if dated != text:
                text = dated; write(page, text)
        medium = a.medium or medium_of(page)
        if not medium:
            sys.exit("studio: which medium? Give the h2 a <span class=\"media-tag svg\"> or pass --medium")
        if medium == "ascii" and "ship copies the text in here" in text:
            art = [n for n in ("media/%s.txt" % slug, "media/%s/%s.txt" % (slug, slug)) if os.path.exists(os.path.join(ROOT, n))]
            if art:
                text = re.sub(r"<!--[^>]*ship copies the text in here[^>]*-->", lambda m: html.escape(read(art[0]).rstrip("\n"), quote=False), text); write(page, text)
        wrong = objections(page, slug, medium)
        if not a.why and not a.local:
            wrong.append('say why in one line: --why "..."')
        if wrong:
            print("Not shipped:"); [print("  FAIL ", w) for w in wrong]
            return 1
        print("looking at it ..."); failed = look([page])
        if "progression.js" in text:
            print("listening to it ..."); failed = ear([os.path.join(ROOT, page)]) or failed
        if failed:
            print("Not shipped. Fix what says FAIL and ship again.")
            return 1
        meta = lambda rx: html.unescape((re.search(rx, text, re.S) or [0, ""])[1]).strip()
        title = a.title or plain(re.sub(r"<span.*?</span>", "", meta(r"<h2[^>]*>(.*?)</h2>")) or re.split(r"\s+(?:—|//|·|\|)\s+", meta(r"<title>(.*?)</title>"))[0])
        front = read("index.html")
        if slug not in [c["slug"] for c in cards()]:
            card = {"href": page, "slug": slug, "medium": medium, "title": html.escape(title, quote=False), "date": today(),
                    "text": html.escape(a.text or meta(r'<meta name="description" content="([^"]*)"'), quote=False),
                    "alt": a.alt or meta(r'<(?:img|canvas)[^>]*(?:alt|aria-label)="([^"]{12,})"') or a.text or meta(r'<meta name="description" content="([^"]*)"'), "image": card_image(slug, medium)}
            at = front.index('<div class="cart-grid">', front.index('<section class="room" id="%s">' % medium)) + len('<div class="cart-grid">')
            write("index.html", front[:at] + "\n" + card_html(card) + front[at:])
        if sky([]):
            write("index.html", front)
            return 1
        dealt = a.card or meta(r'<meta name="card" content="([^"]*)"')
        if dealt:
            head, deck = read_deck()
            for c in deck:
                if c["id"] == dealt:
                    c["made"] = slug
            write_deck(head, deck)
        number = len(cards())
        subject = "Piece #%d: %s (%s)%s" % (number, title, TAGS[medium], " — " + a.why if a.why else "")
        where = lead = LIVE + page
    else:
        subject, where, lead = a.polish, LIVE, LIVE
    write("index.html", rebuild(read("index.html"), lead[len(LIVE):] or None)[0])

    if a.local:
        print("%s\nEverything is in place; nothing committed." % subject)
        return check([])
    stray = [n for _, n in changed_files() if not PLACES.match(n)]
    heavy = [n for s, n in changed_files() if s != "D" and os.path.isfile(os.path.join(ROOT, n)) and os.path.getsize(os.path.join(ROOT, n)) > 8e6]
    if stray or heavy:
        print("Not shipped. These do not belong in the gallery, move them away: " + ", ".join(stray + heavy))
        return 1
    git("add", "-A")
    if check([]):
        print("Not shipped: the front page or a link is wrong. Everything is still here; fix it and ship again.")
        return 1
    body = ("\n\n" + open(a.body, encoding="utf-8").read().strip()) if a.body else ""
    if git("diff", "--cached", "--quiet", check=False)[0]:
        git("commit", "-q", "-m", subject + body + "\n\n" + SIGNED)
    for name, _ in parked() if a.slug else []:
        if re.search(r"/\d{4}-\d\d-\d\d-%s(-\d+)?$" % re.escape(slug), name):
            git("branch", "-q", "-D", name)  # it is on main now
    if catch_up():
        return 1
    print("Committed %s\nIt is not on GitHub yet. Publish it with exactly this, by itself:\n  %s\nIf that is refused, stop there: the work is safe here and goes up with the next push. If it goes through:\n  python3 scripts/studio.py live%s" % (
        git("log", "-1", "--format=%h %s"), push_command(), " " + slug if a.slug else ""))
    return 0


def push_command():
    """Never run from in here. Whoever is allowed to publish does it in the open, where a rule about pushing can see it."""
    return "git -C %s push origin main" % ROOT


def catch_up():
    """Put what is committed here on top of whatever somebody else has pushed meanwhile."""
    if git("fetch", "-q", "origin", check=False)[0] or git("rev-list", "--count", "main..origin/main") == "0":
        return 0
    code, said = git("pull", "-q", "--rebase", "origin", "main", check=False)
    if code:
        git("rebase", "--abort", check=False)
        print("Committed here, but main has moved on GitHub and the two do not fit together by themselves.\n" + said[-600:])
        return 1
    if check([]):
        print("main had moved, and the front page no longer adds up. Put it right: python3 scripts/studio.py ship --polish \"Counted again after somebody else's commit\"")
        return 1
    return 0


def live(args):
    """After the push: has GitHub got it, and is the page up?"""
    where = LIVE + page_of(args[0]) if args else LIVE
    git("fetch", "-q", "origin", check=False)
    ahead = git("rev-list", "--count", "origin/main..main")
    if ahead != "0":
        if catch_up():
            return 1
        print("Not on GitHub yet: %s commit%s. Publish with exactly this, by itself:\n  %s" % (ahead, "" if ahead == "1" else "s", push_command()))
        return 1
    if args and git("cat-file", "-e", "origin/main:" + page_of(args[0]), check=False)[0]:
        print("Not on GitHub: %s was never committed. First: python3 scripts/studio.py ship %s --why \"...\"" % (page_of(args[0]), args[0]))
        return 1
    print("On GitHub: %s\n%s" % (git("log", "-1", "--format=%h %s"), where))
    if args and "github.com" in git("remote", "get-url", "origin"):
        for _ in range(10):  # GitHub needs a minute or two to put it up
            try:
                with urllib.request.urlopen(urllib.request.Request(where, headers={"User-Agent": "Mozilla/5.0"}), timeout=8) as r:
                    if r.status == 200:
                        print("It is live.")
                        return 0
            except OSError:
                time.sleep(9)
        print("The page is not up yet. GitHub is sometimes slow; open the link again in a few minutes.")
    return 0


def park(args):
    if not args:
        sys.exit("studio: park \"why\"")
    if not changed_files():
        print("Nothing to park; the tree is clean.")
        return 0
    home, waiting = git("rev-parse", "--abbrev-ref", "HEAD"), unfinished()
    if home != "main":
        sys.exit("studio: this is not main")
    name = "wip/%s-%s" % (today(), waiting[0] if waiting else "changes")
    taken = [b for b, _ in parked()]
    name += "" if name not in taken else "-%d" % (sum(b.startswith(name) for b in taken) + 1)
    git("switch", "-q", "-c", name)
    git("add", "-A"); git("commit", "-q", "-m", args[0]); git("switch", "-q", "main")
    print("Parked on %s, on this machine only. The tree is clean. To take it up again: python3 scripts/studio.py unpark %s" % (name, name))
    return 0


def unpark(args):
    if not args or args[0] not in [b for b, _ in parked()]:
        sys.exit("studio: unpark one of: " + (", ".join(b for b, _ in parked()) or "nothing is parked"))
    if changed_files():
        sys.exit("studio: the tree is not clean; ship or park what is in it first")
    base, by_hand = git("merge-base", "main", args[0]), []
    for line in git("diff", "--name-status", "--no-renames", base, args[0]).splitlines():
        state, name = line.split("\t", 1)
        if state == "A" and not os.path.exists(os.path.join(ROOT, name)):
            git("checkout", "-q", args[0], "--", name)
        else:
            by_hand.append(name)
    git("reset", "-q")
    print("Back in the tree: %s" % (", ".join(n for _, n in changed_files()) or "nothing new"))
    if by_hand:
        print("It had also changed these, left as main has them (ship rewrites the front page itself): %s\n  to see how: git diff %s %s -- FILE" % (", ".join(by_hand), base[:9], args[0]))
    print("The branch stays until you delete it: git branch -D %s" % args[0])
    return 0


def songs(args):
    """The carousels borrow their 30 seconds from Apple, and a link can die. Which ones have?"""
    def alive(c):
        m = re.search(r'<audio[^>]*src="([^"]+)"', read(c["href"]))
        if not m:
            return c, "has no song"
        src = m.group(1)
        if not src.startswith(("http://", "https://")):  # kept in the folder, so it cannot die
            path = os.path.join(ROOT, os.path.dirname(c["href"]), src)
            return c, None if os.path.exists(path) and os.path.getsize(path) > 5000 else "its song file is missing"
        try:
            with urllib.request.urlopen(urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0", "Range": "bytes=0-99"}), timeout=12) as r:
                return c, None if r.headers.get("Content-Type", "").startswith("audio") else "its song link is not a song any more"
        except urllib.error.HTTPError as e:
            return c, "its song link is dead (%d)" % e.code
        except OSError:
            return c, None  # no network here is not the song's fault
    with ThreadPoolExecutor(6) as pool:
        lost = [(c, why) for c, why in pool.map(alive, [c for c in cards() if c["medium"] == "carousel"]) if why]
    for c, why in lost:
        print("SONG: %s: %s. Find the same recording: https://itunes.apple.com/search?entity=song&term=...  (previewUrl), and change it in %s" % (c["title"], why, c["href"]))
    if not lost and "--quiet" not in args:
        print("every song still plays")
    return 1 if lost else 0


def check(args):
    """Is everything the front page says true? No browser needed, so it runs in CI too."""
    bad, page, listed = [], read("index.html"), cards()
    if rebuild(page)[0] != page:
        bad.append("the front page's counts, latest piece or menu are out of date (studio.py ship puts them right)")
    if len({c["href"] for c in listed}) != len(listed):
        bad.append("a piece has two cards")
    stars = {s["slug"] for s in read_sky()}
    for c in listed:
        if c["slug"] not in stars:
            bad.append("%s has no star (studio.py sky)" % c["title"])
        if not os.path.exists(os.path.join(ROOT, "assets/thumbs", c["slug"] + ".webp")):
            bad.append("%s has no thumbnail (studio.py sky)" % c["title"])
        if not c["alt"]:
            bad.append("%s has no alt text" % c["title"])
    for slug in stars - {c["slug"] for c in listed}:
        bad.append("the sky has a star for %s, which is not in the gallery" % slug)
    for c in read_deck()[1]:
        if c.get("made") and not os.path.exists(os.path.join(ROOT, "pieces", c["made"] + ".html")):
            bad.append("the deck says %s became %s, which does not exist" % (c["id"], c["made"]))
    for c in listed:
        text = read(c["href"])
        if "{{" in text or "}}" in re.sub(r"(?s)<script.*?</script>", "", text):
            bad.append("%s still has the doubled braces of its template, so its style and script do not work" % c["title"])
        if c["medium"] == "carousel" and "<audio" not in text:
            bad.append("%s is a carousel without a song" % c["title"])
        for tag in re.findall(r"<animateTransform[^>]*>", text):
            if 'type="skewX"' in tag and "additive" not in tag and 'transform="translate' in text:
                bad.append("%s: a skewX without additive=\"sum\" throws away where the shape was" % c["title"])
    print("check: %d pieces, %d stars, %d cards in the deck" % (len(listed), len(stars), len(read_deck()[1])))
    for b in bad:
        print("FAIL " + b)
    links = subprocess.run([sys.executable, os.path.join(ROOT, "scripts/check_site.py")], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(links.stdout.decode("utf-8", "replace").rstrip())
    return 1 if bad or links.returncode else 0


if __name__ == "__main__":
    commands = {f.__name__: f for f in (brief, new, look, ear, wall, still, ship, live, park, unpark, sky, check, songs)}
    if len(sys.argv) < 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    if sys.argv[1] in ("look", "ear", "wall", "still") and len(sys.argv) < 3:
        sys.exit("studio: %s what?\n%s" % (sys.argv[1], __doc__))
    sys.exit(commands[sys.argv[1]](sys.argv[2:]))
