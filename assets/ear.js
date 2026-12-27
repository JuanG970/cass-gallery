/* ear.js: a hearing test for whoever wrote the piece and cannot hear it.

   Not loaded by visitors. `python3 scripts/studio.py ear pieces/<slug>.html` opens
   the page with #ear, this renders the music faster than real time, listens to the
   result, and posts back what it heard: levels, the pitches actually sounding under
   each chord name, clicks, mud, how the loop closes, and a picture of all of it. */
(function () {
  'use strict';
  const file = document.currentScript && document.currentScript.dataset.file;
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const db = x => 20 * Math.log10(Math.max(x, 1e-6));
  const round = (x, n) => Number(x.toFixed(n === undefined ? 1 : n));
  const N = 8192;

  function fft(re, im) {
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= N; len <<= 1) {
      const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < N; i += len) {
        let cr = 1, ci = 0;
        for (let k = i; k < i + len / 2; k++) {
          const q = k + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
          re[q] = re[k] - tr; im[q] = im[k] - ti; re[k] += tr; im[k] += ti;
          const n = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = n;
        }
      }
    }
  }

  function listen(buffer, marks, piece) {
    const sr = buffer.sampleRate, L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
    const mono = new Float32Array(L.length);
    let peak = 0, sum = 0, high = 0, lp = 0, clicks = [];
    const k = 1 - Math.exp(-2 * Math.PI * 250 / sr);
    for (let i = 0; i < mono.length; i++) {
      const x = mono[i] = (L[i] + R[i]) / 2;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); sum += x * x;
      lp += k * (x - lp); high += (x - lp) * (x - lp);
    }
    const rms = Math.sqrt(sum / mono.length), phone = Math.sqrt(high / mono.length);
    // A click is one sample out of line with its closest neighbours. A pluck is noisy
    // too, but for longer, so its neighbours are just as rough.
    const bend = j => Math.abs(mono[j] - 2 * mono[j - 1] + mono[j - 2]);
    for (let i = 40; i < mono.length - 40; i++) {
      const d = bend(i);
      if (d < 0.1) continue;
      let near = 0;
      for (let j = 4; j < 30; j++) near += bend(i - j) + bend(i + j);
      if (d > 9 * near / 52 && (!clicks.length || i / sr - clicks[clicks.length - 1] > 0.05)) clicks.push(round(i / sr, 2));
    }
    // Loudness ten times a second.
    const hop = Math.round(sr / 10), curve = [];
    for (let i = 0; i + hop <= mono.length; i += hop) { let s = 0; for (let j = i; j < i + hop; j++) s += mono[j] * mono[j]; curve.push(Math.sqrt(s / hop)); }
    // Twelve bins of pitch class over time.
    const frames = [], every = Math.max(2048, Math.floor(mono.length / 900)), re = new Float64Array(N), im = new Float64Array(N);
    for (let at = 0; at + N <= mono.length; at += every) {
      for (let i = 0; i < N; i++) { re[i] = mono[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
      fft(re, im);
      const c = new Float64Array(12); let centre = 0, all = 1e-12, low = 0;
      for (let b = 8; b < N / 2; b++) {
        const f = b * sr / N, p = re[b] * re[b] + im[b] * im[b];
        centre += f * p; all += p; if (f < 160) low += p;
        if (f < 70 || f > 1900) continue;
        const m = 69 + 12 * Math.log2(f / 440), off = Math.abs(m - Math.round(m));
        if (off < 0.35) c[((Math.round(m) % 12) + 12) % 12] += Math.sqrt(p) * (1 - off) * (f > 900 ? 0.5 : 1);
      }
      frames.push({ t: (at + N / 2) / sr, c, centre: centre / all, low: low / all });
    }
    const heard = marks && marks.map((m, n) => {
      const c = new Float64Array(12), inside = frames.filter(f => f.t >= m.t + 0.05 && f.t < m.t + Math.max(0.25, m.seconds));
      inside.forEach(f => f.c.forEach((x, i) => { c[i] += x; }));
      const all = c.reduce((a, b) => a + b, 1e-9), want = new Set(m.notes.map(e => e.midi % 12));
      let good = 0; want.forEach(p => { good += c[p]; });
      const before = n ? new Set(marks[n - 1].notes.map(e => e.midi % 12)) : new Set(), natural = new Set(want);
      want.forEach(p => { natural.add((p + 7) % 12); natural.add((p + 4) % 12); });
      const stale = Array.from(before).filter(p => !natural.has(p)), old = stale.reduce((a, p) => a + c[p], 0) / Math.max(1, stale.length);
      const slice = curve.slice(Math.floor(m.t * 10), Math.max(Math.floor(m.t * 10) + 1, Math.floor((m.t + m.seconds) * 10)));
      return { chord: m.seg.chord ? m.seg.chord.symbol : '-', numeral: m.seg.numeral, role: m.seg.role, at: round(m.t, 2), seconds: round(m.seconds, 2),
               notes: m.seg.notes, match: round(good / all, 2), blur: want.size ? round(old / (good / want.size + 1e-9), 2) : 0, level: round(db(Math.sqrt(slice.reduce((a, b) => a + b * b, 0) / slice.length))),
               strongest: Array.from(c).map((x, i) => [x, NAMES[i]]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(x => x[1]).join(' ') };
    });
    const mean = f => frames.reduce((a, x) => a + f(x), 0) / Math.max(1, frames.length);
    const body = curve.slice(3, -20), sorted = body.slice().sort((a, b) => a - b);
    const report = {
      seconds: round(buffer.duration), peak: round(peak, 3), rms: round(rms, 3), phone: round(phone, 3), clicks: clicks.slice(0, 8),
      brightness: Math.round(mean(f => f.centre)), low: round(mean(f => f.low), 2),
      range: round(db(sorted[Math.floor(sorted.length * 0.95)] || 1e-6) - db(sorted[Math.floor(sorted.length * 0.1)] || 1e-6)),
      heard, flags: []
    };
    const say = (level, text) => report.flags.push(level + '  ' + text);
    if (peak < 0.3) say('FAIL', 'too quiet: peak ' + report.peak + '. A phone will read this as silence; aim for 0.4 to 0.8.');
    if (peak > 0.97) say('FAIL', 'clipping: peak ' + report.peak + '.');
    if (phone < 0.03) say('WARN', 'almost nothing above 250 Hz, which is all a phone speaker has. Add an upper voice or brighten the sound.');
    if (clicks.length) say('WARN', clicks.length + ' click(s), first at ' + clicks[0] + 's.');
    if (report.low > 0.62) say('WARN', 'bottom-heavy: ' + Math.round(report.low * 100) + '% of the energy is under 160 Hz.');
    if (report.range < 3) say('WARN', 'flat dynamics: loud and quiet moments differ by only ' + report.range + ' dB.');
    if (heard) {
      heard.filter(h => h.blur > 0.55).slice(0, 4).forEach(h => say('WARN', h.chord + ' at ' + h.at + 's is blurred: the chord before it is still ringing. Shorter reverb or longer chords.'));
      heard.filter(h => h.chord !== '-' && h.match < 0.42).slice(0, 4).forEach(h => say('WARN', h.chord + ' at ' + h.at + 's does not come through: the strongest notes are ' + h.strongest + '.'));
      const v = heard.filter(h => h.notes.length), moves = v.slice(1).map((h, i) => h.notes.map((m, j) => m - (v[i].notes[j] === undefined ? m : v[i].notes[j])));
      const top = v.map(h => h.notes[h.notes.length - 1]), each = moves.length ? moves.reduce((a, m) => a + m.reduce((x, y) => x + Math.abs(y), 0) / m.length, 0) / moves.length : 0;
      report.motion = round(each, 2); report.top = top;
      if (v.length > 3 && new Set(top).size < 2) say('WARN', 'the top note never moves, so there is no tune. Try another register or a lead.');
      if (each > 4.5) say('WARN', 'the voices jump ' + report.motion + ' semitones per change on average; the ear will not hear lines.');
      if (new Set(v.map(h => h.role)).size < 2 && v.length > 2) say('NOTE', 'every chord has the same role, so nothing is left or arrived at. Fine if that is the idea.');
    }
    if (piece) { report.key = piece.key.name; report.loop = round(piece.options.feed ? 0 : piece.beats * piece.beat); report.voice = piece.options.voice; report.pattern = String(piece.options.pattern).slice(0, 24); }
    if (!report.flags.length) say('ok', 'nothing to fix by ear.');
    report.picture = draw(frames, curve, marks, buffer.duration, report);
    return report;
  }

  // Pitch classes up the side, time across, the chord's own notes boxed.
  function draw(frames, curve, marks, seconds, report) {
    const c = document.createElement('canvas'), W = c.width = 1000, H = c.height = 460, g = c.getContext('2d');
    const x0 = 44, y0 = 40, w = W - x0 - 12, row = 25, X = t => x0 + t / seconds * w;
    g.fillStyle = '#fbf7ee'; g.fillRect(0, 0, W, H);
    g.font = '13px monospace'; g.textBaseline = 'middle';
    const order = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]; // fifths, so chords make shapes
    let top = 1e-9; frames.forEach(f => f.c.forEach(x => { top = Math.max(top, x); }));
    frames.forEach((f, i) => order.forEach((pc, r) => {
      const a = Math.pow(f.c[pc] / top, 0.6), next = frames[i + 1] ? frames[i + 1].t : f.t + 0.1;
      g.fillStyle = 'rgba(28,40,92,' + a.toFixed(3) + ')'; g.fillRect(X(f.t), y0 + r * row + 1, X(next) - X(f.t) + 1, row - 2);
    }));
    g.fillStyle = '#333'; order.forEach((pc, r) => g.fillText(NAMES[pc], 10, y0 + r * row + row / 2));
    (marks || []).forEach(m => {
      g.strokeStyle = '#d1495b'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(X(m.t), y0 - 6); g.lineTo(X(m.t), y0 + 12 * row); g.stroke();
      g.fillStyle = '#a3263a'; g.fillText(m.seg.chord ? m.seg.chord.symbol : '-', X(m.t) + 3, y0 - 14);
      if (m.seg.chord) new Set(m.seg.chord.pcs).forEach(pc => { g.strokeStyle = 'rgba(209,73,91,.75)'; g.strokeRect(X(m.t) + 1.5, y0 + order.indexOf(pc) * row + 1.5, X(m.t + m.seconds) - X(m.t) - 3, row - 3); });
    });
    const yb = H - 14, h = 78;
    g.strokeStyle = '#2a7f62'; g.lineWidth = 2; g.beginPath();
    curve.forEach((v, i) => { const y = yb - h * Math.min(1, v / 0.35); if (i) g.lineTo(X(i / 10), y); else g.moveTo(X(0), y); });
    g.stroke(); g.fillStyle = '#2a7f62'; g.fillText('loud', 6, yb - 8);
    return c.toDataURL('image/png');
  }

  // The piece photographed at the middle of every chord, as one contact sheet.
  async function strip(piece, marks) {
    if (!piece.canvas) return null;
    const once = piece.options.feed ? marks : marks.slice(0, piece.segments.length); // one pass, spread over the sheet
    const shots = [], n = Math.min(12, Math.max(4, once.length)), pick = Array.from({ length: n }, (_, i) => once[Math.floor(i * once.length / n)]);
    for (let i = 0; i < pick.length; i++) {
      const m = pick[i], twice = pick.indexOf(m) !== i, beat = (m.t - 0.1) / piece.beat + m.seg.beats * (twice ? 0.85 : 0.45);
      piece.pose(beat);
      await new Promise(r => setTimeout(r, 90)); // pictures the piece asked for may still be arriving
      piece.pose(beat);
      const c = document.createElement('canvas'), k = 480 / piece.canvas.width; c.width = 480; c.height = Math.round(piece.canvas.height * k);
      c.getContext('2d').drawImage(piece.canvas, 0, 0, c.width, c.height);
      shots.push([c, (m.seg.chord ? m.seg.chord.symbol : '-') + '  ' + m.seg.numeral + '  beat ' + beat.toFixed(1)]);
    }
    const cols = 3, w = 480, h = shots[0][0].height + 22, out = document.createElement('canvas'), g = out.getContext('2d');
    out.width = cols * w; out.height = Math.ceil(shots.length / cols) * h;
    g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); g.font = '14px monospace';
    shots.forEach(([c, name], i) => { const x = i % cols * w, y = Math.floor(i / cols) * h; g.drawImage(c, x, y); g.fillStyle = '#111'; g.fillText(name, x + 6, y + h - 7); });
    return out.toDataURL('image/png');
  }

  function send(body) { return fetch('/__studio', { method: 'POST', body: JSON.stringify(body) }); }

  (async function () {
    try {
      if (file) {
        const ctx = new OfflineAudioContext(2, 44100, 44100);
        const buffer = await ctx.decodeAudioData(await (await fetch(file)).arrayBuffer());
        return send(listen(buffer, null, null));
      }
      const still = /still=([\d.]+)(?:&crop=([\d.,]+))?/.exec(location.hash);
      if (still) { // one moment, for the gallery card
        window.piece.pose(Number(still[1])); // the first look asks for any pictures it needs, the second has them
        await new Promise(r => setTimeout(r, 400));
        const box = (still[2] || '0,0,1,1').split(',').map(Number), from = window.piece.pose(Number(still[1])).canvas, c = document.createElement('canvas');
        c.width = Math.round(from.width * box[2]); c.height = Math.round(from.height * box[3]);
        c.getContext('2d').drawImage(from, -from.width * box[0], -from.height * box[1]);
        return send({ still: c.toDataURL('image/webp', .9) });
      }
      const passes = window.piece.options.feed ? 12 : window.piece.options.once || window.piece.beats * window.piece.beat > 24 ? 1 : 2;
      const { buffer, marks } = await window.piece.render(passes);
      const report = listen(buffer, marks, window.piece);
      report.strip = await strip(window.piece, marks);
      return send(report);
    } catch (e) { return send({ error: String(e && e.stack || e) }); }
  })();
})();
