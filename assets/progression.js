/* progression.js: the gallery's shared instrument.

   Write a chord chart, get music and a picture that cannot drift from it:

     Progression({ key: 'A minor', tempo: 72, chart: 'Am9 | Fmaj7 | C/E | E7sus4 E7',
                   voice: 'felt', pattern: 'wave', bass: 'root', space: 'hall' })
       .mount('#stage', { draw: function (g, s) { ... } });

   What it does so a piece does not have to: parses the chord symbols (and refuses
   the ones it does not know instead of guessing), finds the voicings that move the
   least from chord to chord all the way round the loop, plays them on synthesized
   instruments, survives the iPhone ringer switch, and hands the draw function the
   exact musical position every frame. No library, no audio files, works from disk.

   Chart syntax   | splits bars, spaces split a bar evenly, % repeats the last bar,
                  Am7:3 E7:1 sets beats by hand, - is a silent rest.
   Voices         felt keys pluck mallet glass pad organ choir shepard
   Patterns       hold strum roll arp down wave alberti pulse offbeat charleston waltz
   Bass           root fifths octaves walk none, or a note name for a pedal ('C2')
   Space          dry room plate hall cathedral                                      */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ theory */

  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const mod = (n, m) => ((n % m) + m) % m;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const hz = midi => 440 * Math.pow(2, (midi - 69) / 12);
  const accidental = a => (a === '#' || a === '♯') ? 1 : (a === 'b' || a === '♭') ? -1 : 0;
  const pretty = s => String(s).replace(/(^|[^u])b/g, '$1♭').replace(/#/g, '♯');

  function noteToMidi(name) {
    const m = /^([A-G])([#b♯♭]?)(-?\d)$/.exec(name);
    return m ? 12 * (Number(m[3]) + 1) + LETTER[m[1]] + accidental(m[2]) : null;
  }

  // The colour wheel laid over the circle of fifths, as on Scriabin's ring of lamps:
  // neighbours in harmony are neighbours in colour. Lightness and strength are even
  // across the wheel (OKLCH), so no key shouts.
  function colour(pc, light, chroma, alpha) {
    const h = (25 + 30 * mod(pc * 7, 12)) * Math.PI / 180, L = light === undefined ? 0.75 : light, C = chroma === undefined ? 0.13 : chroma;
    const a = C * Math.cos(h), b = C * Math.sin(h);
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3), m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3), s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
      .map(x => Math.round(255 * clamp(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055, 0, 1)));
    return alpha === undefined ? 'rgb(' + rgb.join() + ')' : 'rgba(' + rgb.join() + ',' + alpha + ')';
  }

  const noteName = m => ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][mod(m, 12)] + (Math.floor(m / 12) - 1);

  // 'F#m7b5/E' -> { root, bass, ints: [0,3,6,10], ... }, or null when unreadable.
  function parseChord(symbol) {
    const m = /^([A-G])([#b♯♭]?)([^/]*)(?:\/([A-G])([#b♯♭]?))?$/.exec(
      String(symbol).trim().replace('6/9', '69'));
    if (!m) return null;
    const root = mod(LETTER[m[1]] + accidental(m[2]), 12);
    let rest = m[3].replace(/[()\s,]/g, '').replace(/♯/g, '#').replace(/♭/g, 'b')
      .replace(/Δ7?/g, 'maj7').replace(/^M(?=7|9|11|13)/, 'maj').replace(/^mM(?=7|9)/, 'mmaj')
      .replace(/^(?:min|-)/, 'm').replace(/^ø7?/, 'm7b5').replace(/^(?:°|o)/, 'dim').replace(/^\+/, 'aug');
    const suffix = rest;
    const set = new Set();
    let third = 4, fifth = 7, seventh = null;
    const eat = re => { const hit = re.exec(rest); if (hit) rest = rest.slice(hit[0].length); return hit; };

    if (eat(/^dim7/)) { third = 3; fifth = 6; seventh = 9; }
    else if (eat(/^dim/)) { third = 3; fifth = 6; }
    else if (eat(/^aug/)) { fifth = 8; }
    else if (eat(/^m(?!aj)/)) { third = 3; }

    const maj = eat(/^maj(7|9|11|13)?/);
    const num = maj ? maj[1] : (eat(/^(69|13|11|9|7|6|5)/) || [])[1];
    if (maj && maj[1]) seventh = 11;
    if (num === '5') third = null;
    else if (num === '6') set.add(9);
    else if (num === '69') { set.add(9); set.add(14); }
    else if (num) {
      if (seventh === null) seventh = 10;
      if (num !== '7') set.add(14);
      if (num === '11') { set.add(17); if (third === 4) third = null; }
      if (num === '13') set.add(21);
    }
    if (eat(/^alt/)) { seventh = 10; fifth = null; set.add(13); set.add(15); set.add(20); }
    for (let guard = 0; rest && guard < 8; guard++) {
      let hit;
      if ((hit = eat(/^sus([24]?)/))) third = hit[1] === '2' ? 2 : 5;
      else if ((hit = eat(/^add(9|11|13|2|4)/))) set.add({ 9: 14, 11: 17, 13: 21, 2: 14, 4: 17 }[hit[1]]);
      else if (eat(/^b5/)) fifth = 6;
      else if (eat(/^#5/)) fifth = 8;
      else if (eat(/^b9/)) { set.delete(14); set.add(13); }
      else if (eat(/^#9/)) { set.delete(14); set.add(15); }
      else if (eat(/^#11/)) { set.delete(17); set.add(18); if (third === null) third = 4; }
      else if (eat(/^b13/)) { set.delete(21); set.add(20); }
      else break;
    }
    if (rest) return null; // never play a guess
    const ints = [0];
    [third, fifth, seventh].forEach(x => { if (x !== null) ints.push(x); });
    set.forEach(x => ints.push(x));
    ints.sort((a, b) => a - b);
    return {
      symbol: String(symbol).trim(), name: pretty(String(symbol).trim()), suffix, root,
      bass: m[4] ? mod(LETTER[m[4]] + accidental(m[5]), 12) : root,
      ints, third, fifth, seventh,
      pcs: ints.map(i => mod(root + i, 12)),
      minor: third === 3, dominant: third === 4 && seventh === 10
    };
  }

  const SCALES = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10, 11], dorian: [0, 2, 3, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10]
  };

  function parseKey(text) {
    const m = /^([A-G])([#b♯♭]?)\s*(\w+)?$/.exec(String(text || 'C major').trim());
    if (!m) throw new Error('progression: cannot read the key "' + text + '"');
    const mode = (m[3] || 'major').toLowerCase();
    if (!SCALES[mode]) throw new Error('progression: unknown mode "' + m[3] + '"');
    return { tonic: mod(LETTER[m[1]] + accidental(m[2]), 12), mode, scale: SCALES[mode],
             minor: SCALES[mode].includes(3), name: pretty(m[1] + m[2]) + ' ' + mode };
  }

  const MAJOR_ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  const MINOR_ROMAN = ['I', 'bII', 'II', 'III', '#III', 'IV', '#IV', 'V', 'VI', '#VI', 'VII', '#VII'];

  function degree(ch, key) {
    const plain = (key.minor ? MINOR_ROMAN : MAJOR_ROMAN)[mod(ch.root - key.tonic, 12)];
    const roman = plain === '#IV' && /^[A-G][b♭]/.test(ch.symbol) ? 'bV' : plain; // as it was spelled
    return ch.minor ? roman.replace(/[IV]+/, x => x.toLowerCase()) : roman;
  }

  // Roman numeral in context: names a secondary dominant or a tritone substitute
  // only when the next chord really is where it resolves.
  function numeral(ch, key, next) {
    const falls = next ? mod(ch.root - next.root, 12) : -1;
    const toTonic = next && next.root === key.tonic;
    if (ch.dominant && falls === 7 && !toTonic) return 'V7/' + degree(next, key);
    if (ch.dominant && falls === 1) return 'subV7' + (toTonic ? '' : '/' + degree(next, key));
    if (ch.suffix === 'dim7' && falls === 11) return 'vii°7' + (toTonic ? '' : '/' + degree(next, key));
    const tail = ch.suffix.replace(/^m(?!aj)/, '').replace(/^dim/, '°').replace(/^aug/, '+');
    return degree(ch, key) + (/^m7b5/.test(ch.suffix) ? 'ø7' : tail);
  }

  // Where the chord stands: home, near, away, pull (wants to resolve), borrowed.
  function role(ch, key, next) {
    const d = mod(ch.root - key.tonic, 12);
    const inside = ch.pcs.every(pc => key.scale.includes(mod(pc - key.tonic, 12)));
    if (d === 0 && (inside || (key.minor && ch.third === 4 && ch.seventh === null))) return 'home'; // or a Picardy third
    const falls = next ? mod(ch.root - next.root, 12) : -1;
    if ((d === 7 && ch.third === 4) || (ch.dominant && (falls === 7 || falls === 1)) ||
        (ch.fifth === 6 && ch.minor)) return 'pull';
    if (!inside) return 'borrowed';
    return [3, 4, 8, 9].includes(d) ? 'near' : 'away';
  }

  function tension(ch, key) {
    let rough = 0;
    for (let i = 0; i < ch.pcs.length; i++) for (let j = i + 1; j < ch.pcs.length; j++) {
      const ic = Math.min(mod(ch.pcs[i] - ch.pcs[j], 12), mod(ch.pcs[j] - ch.pcs[i], 12));
      rough += ic === 1 ? 1 : ic === 6 ? 0.7 : ic === 2 ? 0.3 : 0;
    }
    const steps = mod((ch.root - key.tonic) * 7, 12);
    return Math.min(1, rough / 3) * 0.55 + Math.min(steps, 12 - steps) / 6 * 0.3 + (ch.dominant ? 0.15 : 0);
  }

  /* ----------------------------------------------------------- voice leading */

  // Which chord tones to sing with n voices. The bass usually has the root, so
  // the third, the seventh and the colour come first and the plain fifth goes first.
  function pickTones(ch, n, rooted) {
    const colour = ch.ints.filter(i => i > 12 || i === 9 || i === 8 || i === 6);
    const order = [];
    const push = i => { if (i !== null && i !== undefined && !order.includes(i)) order.push(i); };
    if (rooted) push(0);
    push(ch.third === null ? ch.fifth : ch.third);
    push(ch.seventh);
    colour.sort((a, b) => b - a).forEach(push);
    push(ch.fifth);
    push(0);
    const out = order.slice(0, n);
    const doubles = [0, ch.fifth, ch.third].filter(i => i !== null);
    for (let i = 0; out.length < n; i++) out.push(doubles[i % doubles.length]);
    return out.map(i => mod(ch.root + i, 12));
  }

  function ownCost(v, register) {
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const span = v[v.length - 1] - v[0];
    let cost = Math.abs(mean - register) * 0.3 + Math.max(0, span - 21) * 0.4 + (span < 7 ? 1 : 0);
    for (let i = 1; i < v.length; i++) {
      const gap = v[i] - v[i - 1];
      if (v[i - 1] < 52 && gap < 7) cost += 2.5;
      if (v[i - 1] < 58 && gap < 3) cost += 2.5;
      if (gap > 12) cost += 2;
      if (gap === 1 && i === v.length - 1) cost += 2.5; // a semitone under the tune hides the tune
    }
    return cost;
  }

  function moveCost(a, b) {
    let sum = 0, leap = 0, cost = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]);
      sum += d; leap = Math.max(leap, d);
      for (let j = i + 1; j < a.length; j++) {
        const before = mod(a[j] - a[i], 12), after = mod(b[j] - b[i], 12);
        if (before === after && (before === 0 || before === 7) &&
            (b[i] - a[i]) * (b[j] - a[j]) > 0) cost += 1.2; // parallel fifths and octaves
      }
    }
    const top = Math.abs(a[a.length - 1] - b[b.length - 1]);
    return cost + sum * 0.6 + Math.max(0, leap - 5) * 0.7 + (top === 0 ? 0.7 : 0) + (top > 7 ? 2 : 0);
  }

  function candidates(ch, o) {
    const pcs = pickTones(ch, o.voices, o.rooted);
    const lo = o.register - 14, hi = o.register + 16;
    const seen = new Map();
    (function place(i, notes) {
      if (i === pcs.length) {
        const v = notes.slice().sort((a, b) => a - b);
        for (let k = 1; k < v.length; k++) if (v[k] === v[k - 1]) return;
        seen.set(v.join(), v);
        return;
      }
      for (let m = lo + mod(pcs[i] - lo, 12); m <= hi; m += 12) place(i + 1, notes.concat(m));
    })(0, []);
    return Array.from(seen.values()).map(v => ({ v, cost: ownCost(v, o.register) }))
      .sort((a, b) => a.cost - b.cost).slice(0, 26);
  }

  // Shortest path through every chord's possible voicings, closed into a loop, so
  // the turnaround is as smooth as the middle.
  function lead(chords, o) {
    const layers = chords.map(ch => candidates(ch, o));
    if (!layers.length) return [];
    let best = null;
    layers[0].slice(0, o.loop ? 9 : 26).forEach(first => {
      let row = [{ cost: first.cost, path: [first.v] }], here = [first];
      for (let i = 1; i < layers.length; i++) {
        row = layers[i].map(c => {
          let win = null;
          for (let k = 0; k < here.length; k++) {
            const cost = row[k].cost + moveCost(here[k].v, c.v);
            if (!win || cost < win.cost) win = { cost, k };
          }
          return { cost: win.cost + c.cost, path: row[win.k].path.concat([c.v]) };
        });
        here = layers[i];
      }
      row.forEach(r => {
        const total = r.cost + (o.loop ? moveCost(r.path[r.path.length - 1], first.v) : 0);
        if (!best || total < best.total) best = { total, path: r.path };
      });
    });
    return best.path;
  }

  // One step at a time, for pieces where the next chord is not known yet.
  function leadFrom(previous, ch, o) {
    const list = candidates(ch, o);
    if (!previous || previous.length !== o.voices) return list[0].v;
    return list.reduce((win, c) => {
      const cost = c.cost + moveCost(previous, c.v);
      return !win || cost < win.cost ? { cost, v: c.v } : win;
    }, null).v;
  }

  function parseChart(chart, meter) {
    if (Array.isArray(chart)) {
      return chart.map(c => typeof c === 'string' ? { chord: c, beats: meter }
        : Object.assign({ beats: meter }, c));
    }
    const out = [];
    let last = [];
    String(chart).split('|').map(b => b.trim()).filter(Boolean).forEach(bar => {
      if (bar === '%') { last.forEach(s => out.push(Object.assign({}, s))); return; }
      const cells = bar.split(/\s+/).map(cell => {
        const m = /^(.*?)(?::([\d.]+))?$/.exec(cell);
        return { chord: m[1], beats: m[2] ? Number(m[2]) : null };
      });
      const taken = cells.reduce((sum, c) => sum + (c.beats || 0), 0);
      const open = cells.filter(c => c.beats === null).length;
      cells.forEach(c => { if (c.beats === null) c.beats = Math.max(0.25, (meter - taken) / open); });
      last = cells;
      cells.forEach(c => out.push(Object.assign({}, c)));
    });
    return out;
  }

  /* ---------------------------------------------------------------- patterns */

  // Each returns [{ at, len, voice, vel }], in beats from the start of the chord.
  const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const runs = (s, order) => each(Math.max(1, Math.round(s.beats * 2)), i => ({
    at: i / 2, len: Math.min(2.5, s.beats - i / 2 + 0.4), voice: order(i), vel: i % 4 === 0 ? 1 : i % 2 ? 0.72 : 0.84 }));
  const chordAt = (s, at, len, vel, spread) => each(s.n, v => ({ at: at + v * (spread || 0), len, voice: v, vel }));
  const PATTERNS = {
    hold: s => chordAt(s, 0, s.beats, 0.9),
    strum: s => chordAt(s, 0, s.beats, 0.9, 0.035),
    roll: s => chordAt(s, 0, s.beats, 0.9, Math.min(0.24, s.beats / s.n / 2)),
    arp: s => runs(s, i => i % s.n),
    down: s => runs(s, i => s.n - 1 - i % s.n),
    wave: s => runs(s, i => { const p = i % (2 * s.n - 2 || 1); return p < s.n ? p : 2 * s.n - 2 - p; }),
    alberti: s => runs(s, i => [0, s.n - 1, 1, s.n - 1][i % 4]),
    pulse: s => [].concat(...each(Math.max(1, Math.floor(s.beats)), b => chordAt(s, b, 0.8, b % 2 ? 0.62 : 0.85))),
    offbeat: s => [].concat(...each(Math.max(1, Math.floor(s.beats)), b => chordAt(s, b + 0.5, 0.3, 0.8))),
    charleston: s => chordAt(s, 0, 1.3, 0.9).concat(s.beats > 1.5 ? chordAt(s, 1.5, Math.min(2, s.beats - 1.5), 0.75) : []),
    waltz: s => [].concat(...each(Math.max(1, Math.floor(s.beats) - 1), b => chordAt(s, b + 1, 0.7, b ? 0.62 : 0.72)))
  };

  function bassLine(kind, s) {
    if (!kind || kind === 'none') return [];
    const pedal = noteToMidi(kind);
    const low = pedal !== null ? pedal : 28 + mod(s.chord.bass - 28, 12) + (mod(s.chord.bass - 28, 12) < 3 ? 12 : 0);
    const fifth = low + (s.chord.fifth || 7) - (low > 38 ? 12 : 0);
    if (kind === 'fifths' && s.beats >= 2) {
      return [{ at: 0, len: s.beats / 2, midi: low, vel: 0.95 }, { at: s.beats / 2, len: s.beats / 2, midi: fifth, vel: 0.75 }];
    }
    if (kind === 'octaves') {
      return each(Math.max(1, Math.round(s.beats * 2)), i => ({ at: i / 2, len: 0.45, midi: low + (i % 2 ? 12 : 0), vel: i % 2 ? 0.6 : 0.9 }));
    }
    if (kind === 'walk') {
      const target = s.next ? 28 + mod(s.next.bass - 28, 12) : low;
      const near = target + 12 * Math.round((low - target) / 12);
      const steps = [low, low + (s.chord.third || 5), fifth, near + (near > low ? -1 : 1)];
      return each(Math.max(1, Math.round(s.beats)), i => ({ at: i, len: 0.95, midi: i === Math.round(s.beats) - 1 && i ? steps[3] : steps[i % 3], vel: i ? 0.75 : 0.9 }));
    }
    return [{ at: 0, len: s.beats, midi: low, vel: 0.9 }];
  }

  /* ------------------------------------------------------------- instruments */

  const RATE = 32000; // every struck or plucked note is computed once and kept
  const noteCache = new Map();

  function rng(seed) {
    let a = (seed * 2654435761) >>> 0 || 1;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // Sum of decaying partials: [frequency, loudness, seconds to fall by 1/e].
  function ring(partials, seconds, attack) {
    const out = new Float32Array(Math.floor(seconds * RATE));
    partials.forEach(([f, amp, tau]) => {
      if (f > RATE * 0.45 || amp < 1e-4) return;
      const w = 2 * Math.PI * f / RATE, r = Math.exp(-1 / (tau * RATE));
      const b1 = 2 * r * Math.cos(w), b2 = -r * r;
      let y1 = 0, y2 = -amp * Math.sin(w) / r;
      for (let i = 0; i < out.length; i++) { const y = b1 * y1 + b2 * y2; y2 = y1; y1 = y; out[i] += y; }
    });
    return finish(out, attack);
  }

  function finish(out, attack) {
    let peak = 1e-6;
    const rise = Math.max(8, Math.floor((attack || 0.002) * RATE)), fall = Math.floor(0.06 * RATE);
    for (let i = 0; i < out.length; i++) {
      if (i < rise) out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / rise);
      if (i > out.length - fall) out[i] *= (out.length - i) / fall;
      peak = Math.max(peak, Math.abs(out[i]));
    }
    for (let i = 0; i < out.length; i++) out[i] /= peak;
    return out;
  }

  const MAKERS = {
    // A piano with the felt down: two strings per note, a hair apart, soft hammer.
    felt(midi) {
      const f = hz(midi), long = 2.7 * Math.pow(2, (60 - midi) / 26), partials = [];
      for (let k = 1; k <= 11; k++) {
        const fk = f * k * Math.sqrt(1 + 0.00035 * k * k);
        const amp = Math.abs(Math.sin(k * Math.PI / 7.3)) * Math.pow(k, -1.15) * Math.exp(-k * f / 3200);
        const tau = long / (1 + 0.42 * (k - 1));
        partials.push([fk * 0.99975, amp, tau], [fk * 1.00032, amp * 0.8, tau * 0.62]);
      }
      const out = ring(partials, Math.min(4.2, long * 2.4 + 0.6), 0.004), noise = rng(midi);
      let low = 0;
      for (let i = 0; i < 0.03 * RATE; i++) { // the hammer, more thud than click
        low += 0.09 * (noise() * 2 - 1 - low);
        out[i] += low * 0.22 * Math.sin(Math.PI * i / (0.03 * RATE));
      }
      return out;
    },
    // An electric piano: a sine bending a sine, brightest at the strike.
    keys(midi) {
      const w = 2 * Math.PI * hz(midi) / RATE, soft = clamp(1.25 - (midi - 48) / 60, 0.35, 1.3);
      const out = new Float32Array(Math.floor(3.4 * RATE));
      for (let i = 0; i < out.length; i++) {
        const t = i / RATE, bend = soft * (1.5 * Math.exp(-t / 0.32) + 0.22);
        out[i] = (Math.sin(w * i + bend * Math.sin(w * i)) + 0.055 * Math.sin(w * i * 14) * Math.exp(-t / 0.05)) * Math.exp(-t / 1.35);
      }
      return finish(out, 0.0025);
    },
    // A string: a burst of noise chasing its own tail through a soft filter.
    pluck(midi) {
      const period = RATE / hz(midi), whole = Math.floor(period - 0.5), frac = period - 0.5 - whole;
      const line = new Float32Array(whole), noise = rng(midi + 7), out = new Float32Array(Math.floor(3 * RATE));
      let low = 0;
      for (let i = 0; i < whole; i++) { low += 0.55 * (noise() * 2 - 1 - low); line[i] = low; }
      const mean = line.reduce((a, b) => a + b, 0) / whole, keep = Math.pow(0.001, period / RATE / clamp(4.6 - midi / 26, 1.2, 3.6));
      const c = (1 - frac) / (1 + frac);
      let last = 0, ap = 0, apIn = 0;
      for (let i = 0; i < out.length; i++) {
        const j = i % whole, x = line[j] - (i < whole ? mean : 0);
        out[i] = x;
        const smooth = keep * 0.5 * (x + last); last = x;
        ap = c * (smooth - ap) + apIn; apIn = smooth;
        line[j] = ap;
      }
      return finish(out, 0.0012);
    },
    // Struck metal bars: the second partial of a tuned bar is two octaves up.
    mallet(midi) {
      const f = hz(midi), long = 1.9 * Math.pow(2, (60 - midi) / 30);
      return ring([[f, 1, long], [f * 1.0015, 0.35, long * 0.8], [f * 3.98, 0.2, long * 0.22], [f * 9.1, 0.07, 0.05]], 3.2, 0.003);
    },
    // A wet finger on a wine glass.
    glass(midi) {
      const f = hz(midi);
      return ring([[f, 1, 2.2], [f * 1.002, 0.6, 1.9], [f * 2.003, 0.22, 1.3], [f * 3.01, 0.08, 0.8], [f * 4.24, 0.03, 0.5]], 4.4, 0.16);
    },
    // A round bass with enough second and third harmonic to exist on a phone.
    bass(midi) {
      const f = hz(midi);
      return ring([[f, 1, 1.7], [f * 2, 0.62, 1.2], [f * 3, 0.36, 0.7], [f * 4, 0.16, 0.4], [f * 5, 0.07, 0.25]], 3.6, 0.007);
    },
    // Every octave of one note at once under a fixed hill of loudness, so the ear
    // hears which note it is and cannot say how high. There are only twelve.
    shepard(midi) {
      const pc = mod(midi, 12), partials = [];
      for (let m = 24 + pc; m <= 104; m += 12) {
        const hill = Math.exp(-Math.pow((m - 63) / 15, 2) / 2), f = hz(m), tau = 1.5 * Math.pow(2, (60 - m) / 40);
        partials.push([f, hill, tau], [f * 1.0012, hill * 0.5, tau * 0.8], [f * 3, hill * 0.05, tau * 0.3]);
      }
      return ring(partials, 3, 0.006);
    }
  };
  const TRIM = { felt: 0.33, keys: 0.25, pluck: 0.62, mallet: 0.28, glass: 0.24, bass: 0.36, shepard: 0.3, pad: 0.085, organ: 0.1, choir: 0.1 };
  const RELEASE = { felt: 0.22, keys: 0.16, pluck: 0.14, mallet: 0.5, glass: 0.6, bass: 0.09, shepard: 0.4, pad: 0.7, organ: 0.09, choir: 0.4 };
  const SPACES = { dry: [0.25, 0], room: [0.9, 0.55], plate: [1.8, 0.75], hall: [3, 0.7], cathedral: [5.2, 0.8] }; // seconds, send

  function samples(voice, midi) {
    const id = voice + (voice === 'shepard' ? mod(midi, 12) : midi);
    if (!noteCache.has(id)) noteCache.set(id, MAKERS[voice](midi));
    return noteCache.get(id);
  }

  // One set of wiring for a context, live or offline: notes -> reverb -> limiter.
  function Rig(ctx, space) {
    const buffers = new Map();
    const bus = ctx.createGain(), send = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
    const out = ctx.createGain(), wet = SPACES[space] || SPACES.room;
    limiter.threshold.value = -10; limiter.ratio.value = 5; limiter.knee.value = 8;
    limiter.attack.value = 0.006; limiter.release.value = 0.2;
    bus.connect(limiter);
    if (wet[1]) {
      const hall = ctx.createConvolver(), len = Math.floor(wet[0] * ctx.sampleRate), ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c), noise = rng(11 + c);
        let low = 0;
        for (let i = 0; i < len; i++) { // the tail darkens as it dies, like a room
          const t = i / len;
          low += (0.75 - 0.6 * t) * (noise() * 2 - 1 - low);
          d[i] = i < 0.012 * ctx.sampleRate ? 0 : low * Math.pow(1 - t, 2.6) * Math.exp(-3.2 * t);
        }
      }
      hall.buffer = ir; send.gain.value = wet[1];
      bus.connect(send); send.connect(hall); hall.connect(limiter);
    }
    limiter.connect(out);
    this.ctx = ctx; this.bus = bus; this.out = out; this.limiter = limiter;
    this.buffer = (voice, midi) => {
      const data = samples(voice, midi);
      if (!buffers.has(data)) {
        const b = ctx.createBuffer(1, data.length, RATE);
        b.getChannelData(0).set(data); buffers.set(data, b);
      }
      return buffers.get(data);
    };
  }

  const waves = new WeakMap();
  function wave(ctx, kind, midi) {
    if (!waves.has(ctx)) waves.set(ctx, new Map());
    const id = kind === 'choir' ? 'choir' + midi : kind, box = waves.get(ctx);
    if (!box.has(id)) {
      const n = 28, re = new Float32Array(n), im = new Float32Array(n), f = hz(midi);
      if (kind === 'organ') [0, 1, 0.9, 0.55, 0.42, 0, 0.18, 0, 0.14].forEach((a, i) => { im[i] = a; });
      else for (let k = 1; k < n; k++) { // an open 'ah': three resonances of a throat
        const hump = (c, w, a) => a * Math.exp(-Math.pow((k * f - c) / w, 2));
        im[k] = Math.pow(k, -0.9) * (0.12 + hump(700, 220, 1) + hump(1150, 260, 0.55) + hump(2700, 420, 0.22)) + (k === 1 ? 0.35 : 0);
      }
      box.set(id, ctx.createPeriodicWave(re, im));
    }
    return box.get(id);
  }

  // Sound one note at time t. Returns its sources so a stop can end them.
  Rig.prototype.play = function (voice, midi, t, seconds, vel, bright, into) {
    const ctx = this.ctx, amp = ctx.createGain(), tone = ctx.createBiquadFilter(), srcs = [];
    const level = TRIM[voice] * vel, end = t + seconds, rel = RELEASE[voice];
    tone.type = 'lowpass'; tone.Q.value = 0.4;
    let tail = amp;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = voice === 'bass' ? 0 : clamp((midi - 64) / 44, -0.4, 0.4);
      amp.connect(pan); tail = pan;
    }
    tail.connect(into || this.bus);
    tone.connect(amp);
    if (MAKERS[voice]) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer(voice, midi);
      tone.frequency.value = voice === 'bass' ? 1600 : 900 + 7000 * Math.pow(vel, 1.6) * (0.55 + bright);
      amp.gain.setValueAtTime(level, t);
      amp.gain.setValueAtTime(level, end);
      amp.gain.setTargetAtTime(0, end, rel / 3);
      src.connect(tone); src.start(t); src.stop(end + rel * 2);
      srcs.push(src);
    } else {
      const rise = voice === 'pad' ? Math.min(0.6, seconds * 0.35) : voice === 'choir' ? Math.min(0.32, seconds * 0.3) : 0.012;
      tone.frequency.value = voice === 'pad' ? 500 + 2300 * bright : 5200;
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(level, t + rise);
      amp.gain.setValueAtTime(level, Math.max(t + rise, end));
      amp.gain.setTargetAtTime(0, Math.max(t + rise, end), rel / 3);
      const spread = voice === 'pad' ? [-7, 0, 6] : voice === 'choir' ? [-6, 5] : [0];
      spread.forEach((cents, i) => {
        const o = ctx.createOscillator();
        if (voice === 'pad') o.type = i === 1 ? 'triangle' : 'sawtooth';
        else o.setPeriodicWave(wave(ctx, voice, midi));
        o.frequency.value = hz(midi); o.detune.value = cents;
        if (voice === 'choir') { // singers settle into vibrato, never in step
          const lfo = ctx.createOscillator(), depth = ctx.createGain();
          lfo.frequency.value = 4.6 + 0.5 * i + mod(midi, 5) * 0.12;
          depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(7, t + 0.9);
          lfo.connect(depth); depth.connect(o.detune);
          lfo.start(t); lfo.stop(end + rel * 2); srcs.push(lfo);
        }
        o.connect(tone); o.start(t); o.stop(end + rel * 2); srcs.push(o);
      });
    }
    return srcs;
  };

  /* --------------------------------------------------------------- the piece */

  function Piece(options) {
    const o = this.options = Object.assign({
      key: 'C major', tempo: 80, meter: 4, chart: 'C | F | G | C', voice: 'felt', pattern: 'hold',
      bass: 'root', space: 'room', voices: 4, register: 64, swing: 0, feel: 0.5, seed: 1,
      once: false, lead: null, voicings: null, feed: null
    }, options);
    if (o.pattern && typeof o.pattern !== 'function' && !PATTERNS[o.pattern]) throw new Error('progression: unknown pattern "' + o.pattern + '"');
    if (!TRIM[o.voice]) throw new Error('progression: unknown voice "' + o.voice + '"');
    this.key = parseKey(o.key);
    this.beat = 60 / o.tempo;
    this.solve = { voices: o.voices, register: o.register, rooted: o.bass === 'none', loop: !o.once };
    this.segments = [];
    this.playing = false;
    this.volume = 0.85;
    this.passes = 0;
    this.live = [];
    if (o.feed) this.beats = Infinity; else this.setChart(o.chart);
  }

  Piece.prototype.setChart = function (chart) {
    const o = this.options, cells = parseChart(chart, o.meter);
    const chords = cells.map(c => {
      if (c.chord === '-') return null;
      const ch = parseChord(c.chord);
      if (!ch) throw new Error('progression: cannot read the chord "' + c.chord + '"');
      return ch;
    });
    const sounding = chords.filter(Boolean);
    const voiced = o.voicings || lead(sounding, this.solve);
    let at = 0, n = 0;
    this.segments = cells.map((c, i) => {
      const seg = Object.assign({}, c, { i, start: at, chord: chords[i], next: null, notes: [], numeral: '', role: 'rest', tension: 0 });
      at += c.beats;
      if (chords[i]) seg.notes = voiced[n++ % voiced.length].slice();
      return seg;
    });
    this.beats = at;
    this.segments.forEach((s, i) => {
      if (!s.chord) return;
      for (let k = 1; k <= this.segments.length && !s.next; k++) {
        const j = i + k;
        if (j >= this.segments.length && o.once) break;
        s.next = this.segments[j % this.segments.length].chord;
      }
      this.describe(s);
      const before = this.segments[mod(i - 1, this.segments.length)];
      s.was = before.chord ? before.notes : undefined; // so a pattern can strike only what changed
    });
    return this;
  };

  Piece.prototype.describe = function (s) {
    s.numeral = pretty(numeral(s.chord, this.key, s.next));
    s.role = role(s.chord, this.key, s.next);
    s.tension = tension(s.chord, this.key);
    return s;
  };

  // With a feed, chords are invented as they are needed and voiced from the last one.
  Piece.prototype.segment = function (n) {
    const o = this.options;
    if (!o.feed) return this.segments[n % this.segments.length];
    while (this.segments.length <= n) {
      const prev = this.segments[this.segments.length - 1];
      const cell = o.feed(this.segments.length, prev);
      const s = Object.assign({ beats: o.meter }, cell, { i: this.segments.length, start: prev ? prev.start + prev.beats : 0, next: null });
      s.chord = parseChord(cell.chord);
      if (!s.chord) throw new Error('progression: cannot read the chord "' + cell.chord + '"');
      s.notes = cell.notes || leadFrom(prev && prev.notes, s.chord, this.solve);
      s.was = prev && prev.notes;
      this.segments.push(this.describe(s));
    }
    return this.segments[n];
  };

  // Every note of one chord as [{ beat, len, midi, vel, inst, voice, part }].
  Piece.prototype.events = function (s, pass) {
    if (!s.chord) return [];
    const o = this.options, dice = rng(o.seed * 97 + s.i * 13 + pass * 7 + 1), out = [];
    const pattern = s.pattern || o.pattern, make = typeof pattern === 'function' ? pattern : PATTERNS[pattern];
    if (!make) throw new Error('progression: unknown pattern "' + pattern + '"');
    const loud = 0.68 + 0.26 * s.tension;
    const add = (e, midi, inst, part) => {
      let beat = e.at;
      if (o.swing && Math.abs(mod(beat, 1) - 0.5) < 0.01) beat += o.swing / 2;
      if (part !== 'lead') beat += (dice() - 0.5) * 0.03 * o.feel;
      out.push({ beat: s.start + Math.max(0, beat), len: e.len, midi, inst, part, voice: e.voice === undefined ? -1 : e.voice,
                 vel: clamp((e.vel || 0.8) * (part === 'lead' ? 1 : loud) * (1 + (dice() - 0.5) * 0.16 * o.feel), 0.05, 1), seg: s.i });
    };
    make({ beats: s.beats, n: s.notes.length, chord: s.chord, next: s.next, pass, dice, notes: s.notes, was: s.was })
      .forEach(e => add(e, e.midi !== undefined ? e.midi : s.notes[clamp(e.voice, 0, s.notes.length - 1)], e.inst || s.voice || o.voice, 'chord'));
    bassLine(s.bass || o.bass, s).forEach(e => add(e, e.midi, 'bass', 'bass'));
    if (o.lead === 'top') add({ at: 0, len: s.beats, vel: 0.75, voice: s.notes.length - 1 }, s.notes[s.notes.length - 1] + 12, o.leadVoice || o.voice, 'lead');
    else if (Array.isArray(o.lead)) o.lead.forEach(([beat, name, len, vel]) => {
      if (beat >= s.start && beat < s.start + s.beats) add({ at: beat - s.start, len, vel: vel || 0.85 }, noteToMidi(name), o.leadVoice || o.voice, 'lead');
    });
    return out.sort((a, b) => a.beat - b.beat);
  };

  /* --------------------------------------------------------------- transport */

  // iOS mutes Web Audio with the ringer switch unless the page claims a media
  // session. Must run inside the tap. The second path is for iOS 16.3 and older.
  let keepAlive = null, session = 'none';
  function claimSession() {
    try { if (global.navigator.audioSession) { global.navigator.audioSession.type = 'playback'; session = 'audiosession'; return; } } catch (e) { /* older engine */ }
    try {
      if (!keepAlive) {
        const n = 4000, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
        const put = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
        put(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true);
        v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
        v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, n * 2, true);
        keepAlive = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
        keepAlive.loop = true; keepAlive.volume = 0;
        keepAlive.setAttribute('playsinline', ''); keepAlive.setAttribute('aria-hidden', 'true');
        keepAlive.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none';
        document.body.appendChild(keepAlive);
      }
      keepAlive.play().catch(() => {});
      session = 'element';
    } catch (e) { session = 'none'; }
  }

  let audio = null; // one context per page, shared by every piece on it
  Piece.prototype.wake = function () {
    claimSession();
    if (!audio) audio = new (global.AudioContext || global.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
    if (!this.rig) {
      this.rig = new Rig(audio, this.options.space);
      this.meter = audio.createAnalyser(); this.meter.fftSize = 2048;
      this.master = audio.createGain(); this.master.gain.value = this.volume;
      this.rig.out.connect(this.meter); this.rig.out.connect(this.master); this.master.connect(audio.destination);
    }
    return audio;
  };

  Piece.prototype.now = function () { return this.posed !== undefined ? this.posed : this.playing && audio ? Math.max(0, (audio.currentTime - this.zero) / this.beat) : this.idle || 0; };

  Piece.prototype.play = function (from) {
    if (this.playing) this.stop(true);
    const ctx = this.wake(), first = from || 0;
    if (this.options.feed) this.segments = [];
    this.playing = true;
    this.live = []; this.sources = [];
    this.run = ctx.createGain(); this.run.connect(this.rig.bus);
    this.count = first;
    this.zero = ctx.currentTime + 0.12 - (first ? this.segment(first).start * this.beat : 0);
    this.fill();
    this.timer = setInterval(() => this.fill(), 90);
    if (this.onchange) this.onchange(true);
    return this;
  };

  Piece.prototype.fill = function () {
    const o = this.options, horizon = audio.currentTime + (global.document.hidden ? 2.6 : o.ahead || 1.6), loop = this.segments.length;
    for (;;) {
      if (!o.feed && o.once && this.count >= loop) {
        if (this.now() > this.beats + (o.ring || 2)) this.stop();
        break;
      }
      const pass = o.feed ? 0 : Math.floor(this.count / loop), s = this.segment(this.count);
      const base = o.feed ? 0 : pass * this.beats;
      if (this.zero + (base + s.start) * this.beat > horizon) break;
      this.events(s, pass).forEach(e => {
        const t = Math.max(audio.currentTime + 0.005, this.zero + (base + e.beat) * this.beat);
        this.rig.play(e.inst, e.midi, t, e.len * this.beat, e.vel, s.tension, this.run).forEach(x => this.sources.push([x, t + e.len * this.beat + 2]));
        this.live.push(Object.assign({}, e, { on: base + e.beat }));
      });
      this.count++;
      this.passes = pass;
    }
    const beat = this.now(), t = audio.currentTime;
    this.live = this.live.filter(e => e.on + e.len > beat - 8);
    this.sources = this.sources.filter(x => x[1] > t);
  };

  Piece.prototype.stop = function (quiet) {
    if (!this.playing) return this;
    this.rest = this.now(); // where it was, for pieces that stay where they stop
    clearInterval(this.timer);
    this.playing = false;
    const run = this.run, sources = this.sources;
    run.gain.setTargetAtTime(0, audio.currentTime, 0.05);
    setTimeout(() => { sources.forEach(x => { try { x[0].stop(); } catch (e) { /* already done */ } }); run.disconnect(); }, 350);
    this.live = [];
    if (!quiet && this.onchange) this.onchange(false);
    return this;
  };

  Piece.prototype.toggle = function () { return this.playing ? this.stop() : this.play(); };

  // Sound one chord now, led from whatever was struck before it.
  Piece.prototype.strike = function (symbol, how) {
    const h = how || {}, ch = parseChord(symbol);
    if (!ch) throw new Error('progression: cannot read the chord "' + symbol + '"');
    const ctx = this.wake(), notes = h.notes || leadFrom(this.struck, ch, this.solve), t = ctx.currentTime + 0.02;
    const seconds = h.seconds || 2.2, voice = h.voice || this.options.voice;
    notes.forEach((m, i) => this.rig.play(voice, m, t + i * (h.spread === undefined ? 0.022 : h.spread), seconds, h.vel || 0.8, 0.4));
    if (this.options.bass !== 'none' && h.bass !== false) bassLine('root', { chord: ch, beats: 4 }).forEach(b => this.rig.play('bass', b.midi, t, seconds, 0.7, 0.3));
    this.struck = notes;
    return { chord: ch, notes };
  };

  Piece.prototype.level = function () {
    if (!this.meter) return { rms: 0, peak: 0 };
    const buf = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(buf);
    let sum = 0, peak = 0;
    for (let i = 0; i < buf.length; i++) { sum += buf[i] * buf[i]; peak = Math.max(peak, Math.abs(buf[i])); }
    return { rms: Math.sqrt(sum / buf.length), peak };
  };

  Piece.prototype.setVolume = function (v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, audio.currentTime, 0.03);
  };

  // The same notes through the same wiring, faster than real time, with nobody listening.
  Piece.prototype.render = function (passes) {
    const n = this.options.feed ? (passes || 8) : this.segments.length * (passes || 1);
    let total = 0;
    for (let i = 0; i < n; i++) total += this.segment(i).beats;
    const seconds = 0.1 + total * this.beat + 2.5, Offline = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const ctx = new Offline(2, Math.ceil(seconds * 44100), 44100), rig = new Rig(ctx, this.options.space);
    rig.out.connect(ctx.destination);
    const marks = [];
    let at = 0;
    for (let i = 0; i < n; i++) {
      const s = this.segment(i), pass = this.options.feed ? 0 : Math.floor(i / this.segments.length), notes = this.events(s, pass);
      notes.forEach(e => rig.play(e.inst, e.midi, 0.1 + (at + e.beat - s.start) * this.beat, e.len * this.beat, e.vel, s.tension));
      marks.push({ seg: s, t: 0.1 + at * this.beat, seconds: s.beats * this.beat, notes });
      at += s.beats;
    }
    return ctx.startRendering().then(buffer => ({ buffer, marks }));
  };

  /* ----------------------------------------------------------------- picture */

  const ease = x => x * x * (3 - 2 * x);

  // Hold still at one beat as if playing, so a tool can photograph any moment.
  Piece.prototype.pose = function (beat) {
    const o = this.options, loop = o.feed ? 0 : this.beats;
    this.playing = true; this.posed = beat; this.live = [];
    for (let i = 0, base = 0; ; i++) {
      const s = this.segment(i);
      base = loop ? Math.floor(i / this.segments.length) * loop : 0;
      if (base + s.start > beat + 2 * o.meter) break;
      this.events(s, loop ? Math.floor(i / this.segments.length) : 0).forEach(e => this.live.push(Object.assign({}, e, { on: base + e.beat })));
      if (o.once && i === this.segments.length - 1) break;
    }
    this.live = this.live.filter(e => e.on + e.len > beat - 8);
    if (this.paint) this.paint();
    return this;
  };

  // Where the music is, in the shape a drawing wants.
  Piece.prototype.state = function () {
    const abs = this.now(), o = this.options;
    let n, at;
    if (o.feed) {
      n = Math.max(0, this.segments.findIndex(s => s.start + s.beats > abs));
      at = abs;
    } else {
      at = o.once ? Math.min(abs, this.beats - 1e-6) : mod(abs, this.beats);
      n = this.segments.findIndex(s => s.start + s.beats > at);
      if (n < 0) n = this.segments.length - 1;
    }
    const seg = this.segments[n] || null;
    if (!seg) return { playing: this.playing, abs, beat: 0, seg: null, voices: [], notes: [], level: 0, tension: 0 };
    const before = o.feed || (o.once && abs < this.beats && n === 0) ? this.segments[n - 1] : this.segments[mod(n - 1, this.segments.length)];
    const inside = at - seg.start, glide = ease(clamp(inside / Math.min(0.5, seg.beats / 2), 0, 1));
    const from = before && before.notes.length === seg.notes.length && (abs >= seg.beats || !this.playing) ? before.notes : seg.notes;
    return {
      playing: this.playing, abs, beat: at, index: n, seg, inside, progress: clamp(inside / seg.beats, 0, 1),
      pass: isFinite(this.beats) ? Math.floor(abs / this.beats) : 0,
      chord: seg.chord, next: o.feed ? this.segments[n + 1] : this.segments[(n + 1) % this.segments.length],
      voices: seg.notes.map((m, i) => ({ midi: from[i] + (m - from[i]) * glide, from: from[i], to: m, move: m - from[i] })),
      notes: this.live.filter(e => e.on <= abs).map(e => Object.assign({ age: abs - e.on, held: abs - e.on < e.len }, e)),
      coming: this.live.filter(e => e.on > abs),
      tension: before ? before.tension + (seg.tension - before.tension) * glide : seg.tension,
      level: this.posed !== undefined ? 0.1 : this.playing ? this.level().rms : 0
    };
  };

  const CSS = `
.pg-stage{position:relative;width:100%;margin-top:14px;aspect-ratio:var(--pg-aspect,16/10);overflow:hidden;border-radius:6px;border:1px solid var(--pg-line,rgba(255,255,255,.16));background:var(--pg-ground,#0a0e27);cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.pg-stage:focus-visible{outline:3px solid var(--accent-cyan,#00f5ff);outline-offset:3px}
.pg-stage canvas{display:block;width:100%;height:100%}
.pg-play{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);padding:10px 18px;border-radius:999px;font:600 13px/1 var(--font-mono,ui-monospace,Menlo,monospace);letter-spacing:.06em;color:var(--pg-play-ink,#fff);background:var(--pg-play,rgba(10,14,39,.82));pointer-events:none;transition:opacity .3s;white-space:nowrap}
.pg-stage.is-playing .pg-play{opacity:0}
.pg-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;margin:14px 0 30px;font:500 13px/1.3 var(--font-mono,ui-monospace,Menlo,monospace);color:var(--fg-dim,#9999c2)}
.pg-chart{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;flex:1 1 320px}
.pg-chart button{min-width:44px;min-height:44px;padding:6px 10px;border-radius:5px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.03);color:var(--fg,#e8e8ff);font:600 14px/1.25 var(--font-mono,ui-monospace,Menlo,monospace);cursor:pointer;transition:background .15s,border-color .15s}
.pg-chart button small{display:block;font-weight:400;font-size:11px;color:var(--fg-dim,#9999c2)}
.pg-chart button:hover{border-color:var(--pg-accent,#00f5ff)}
.pg-chart button[aria-current=true]{border-color:var(--pg-accent,#00f5ff);background:color-mix(in srgb,var(--pg-accent,#00f5ff) 18%,transparent)}
.pg-vol{display:flex;align-items:center;gap:8px}
.pg-vol input{width:120px;accent-color:var(--pg-accent,#00f5ff)}`;

  Piece.prototype.mount = function (target, how) {
    const h = how || {}, stage = typeof target === 'string' ? document.querySelector(target) : target, self = this;
    if (!document.getElementById('pg-css')) {
      const style = document.createElement('style');
      style.id = 'pg-css'; style.textContent = CSS;
      document.head.insertBefore(style, document.head.firstChild);
    }
    stage.classList.add('pg-stage');
    stage.tabIndex = 0;
    stage.setAttribute('role', 'button');
    const label = h.label || 'the progression';
    const canvas = document.createElement('canvas'), pill = document.createElement('div');
    canvas.setAttribute('aria-hidden', 'true');
    pill.className = 'pg-play'; pill.textContent = '▶ ' + (h.invite || 'play'); // the text form, not the emoji
    stage.append(canvas, pill);
    const g = canvas.getContext('2d');
    const calm = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    let W = 0, H = 0, frame = 0;

    function paint() {
      const s = self.state();
      s.W = W; s.H = H; s.reduced = calm.matches; s.piece = self; s.clock = performance.now() / 1000;
      g.save(); h.draw(g, s); g.restore();
      if (chart) mark(s.playing && s.seg ? s.seg.i : -1);
      return s;
    }
    function loop() { paint(); frame = self.playing || h.always ? requestAnimationFrame(loop) : 0; }
    function kick() { if (!frame) frame = requestAnimationFrame(loop); }
    function size() {
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      W = stage.clientWidth; H = stage.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint();
    }

    let chart = null, marked = -2, mark = () => {};
    if (h.chart !== false && !this.options.feed) {
      const bar = document.createElement('div');
      bar.className = 'pg-bar';
      chart = document.createElement('ol'); chart.className = 'pg-chart';
      chart.setAttribute('aria-label', 'Chords. Press one to hear it, or to jump there while playing');
      const buttons = this.segments.map(s => {
        const li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button';
        b.append(s.chord ? s.chord.name : 'rest');
        const small = document.createElement('small'); small.textContent = s.numeral || ' '; b.append(small);
        b.addEventListener('click', () => {
          if (self.playing) self.play(s.i);
          else if (s.chord) { self.idle = s.start + 1e-6; self.strike(s.chord.symbol, { notes: s.notes }); paint(); }
        });
        li.append(b); chart.append(li);
        return b;
      });
      mark = i => { if (i !== marked) { buttons.forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }); marked = i; } };
      const vol = document.createElement('label'), range = document.createElement('input');
      vol.className = 'pg-vol'; range.type = 'range'; range.min = 0; range.max = 100; range.value = Math.round(this.volume * 100);
      range.addEventListener('input', () => self.setVolume(range.value / 100));
      vol.append('volume', range);
      bar.append(chart, vol);
      stage.after(bar);
    }

    const say = () => { stage.setAttribute('aria-label', (self.playing ? 'Stop ' : 'Play ') + label); stage.setAttribute('aria-pressed', String(self.playing)); };
    this.onchange = playing => { stage.classList.toggle('is-playing', playing); if (!playing) self.idle = 0; say(); kick(); };
    say();
    stage.addEventListener('click', ev => {
      const box = stage.getBoundingClientRect();
      if (h.tap && h.tap(ev.clientX - box.left, ev.clientY - box.top, self) === true) { kick(); return; }
      self.toggle();
    });
    stage.addEventListener('keydown', ev => {
      if (h.keys && h.keys(ev, self) === true) { ev.preventDefault(); kick(); return; }
      if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); self.toggle(); }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !self.playing) return;
      if (audio.state !== 'running') audio.resume();
      if (keepAlive && keepAlive.paused) keepAlive.play().catch(() => {});
    });
    if (global.ResizeObserver) new ResizeObserver(size).observe(stage); else global.addEventListener('resize', size);
    size(); kick();

    // Work out the notes while nobody is waiting for them.
    if (!this.options.feed) {
      const jobs = [];
      this.segments.forEach(s => this.events(s, 0).forEach(e => { if (MAKERS[e.inst]) jobs.push([e.inst, e.midi]); }));
      const idle = global.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 60));
      const work = left => { while (jobs.length && left.timeRemaining() > 4) samples.apply(null, jobs.pop()); if (jobs.length) idle(work); };
      idle(work);
    }

    global.piece = this;                       // piece.probe() in a console says what it is doing
    this.redraw = kick; this.paint = paint; this.canvas = canvas;
    if (/(^#|&)ear\b/.test(global.location.hash)) { // scripts/studio.py ear opens the page this way
      const s = document.createElement('script');
      s.src = new URL('ear.js', SELF).href; document.head.append(s);
    }
    return this;
  };

  Piece.prototype.probe = function () {
    const s = this.state(), l = this.level();
    return { playing: this.playing, audio: audio ? audio.state : 'asleep', session, chord: s.chord ? s.chord.symbol : null,
             beat: Number(s.beat.toFixed(2)), pass: s.pass, sounding: s.notes.filter(n => n.held).length,
             rms: Number(l.rms.toFixed(4)), peak: Number(l.peak.toFixed(4)) };
  };

  const SELF = global.document && global.document.currentScript ? global.document.currentScript.src : '';
  const Progression = options => new Piece(options);
  Object.assign(Progression, { parse: parseChord, key: parseKey, numeral, role, tension, voiceLead: lead, leadFrom, chart: parseChart,
                               midi: noteToMidi, noteName, colour, pretty, hz, rng, patterns: Object.keys(PATTERNS), figure: PATTERNS, voices: Object.keys(TRIM).filter(v => v !== 'bass'),
                               spaces: Object.keys(SPACES), moveCost, candidates, sample: samples, rate: RATE });
  if (typeof module !== 'undefined' && module.exports) module.exports = Progression;
  global.Progression = Progression;
})(typeof window !== 'undefined' ? window : globalThis);
