// node scripts/test_music.mjs: the chord engine reads what it should, and every card in the deck does what it says.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = createRequire(import.meta.url)(path.join(ROOT, 'assets/progression.js'));
const mod = (n, m) => ((n % m) + m) % m;
let bad = 0, count = 0;
const ok = (what, yes, more) => { count++; if (!yes) { bad++; console.log('FAIL ' + what + (more === undefined ? '' : '  ' + JSON.stringify(more))); } };
const same = (what, a, b) => ok(what, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const refuses = (what, f) => { try { f(); ok(what, false, 'no error'); } catch (e) { ok(what, /^progression: /.test(e.message), e.message); } };

/* ---- reading chords ---- */
const PCS = {
  C: [0, 4, 7], Am9: [9, 0, 4, 7, 11], Fmaj7: [5, 9, 0, 4], 'C/E': [0, 4, 7], E7sus4: [4, 9, 11, 2], Bm7b5: [11, 2, 5, 9], Cdim7: [0, 3, 6, 9], 'C+': [0, 4, 8],
  G13: [7, 11, 2, 5, 9, 4], 'Bbmaj7#11': [10, 2, 5, 9, 4], 'Am(maj7)': [9, 0, 4, 8], Ammaj7: [9, 0, 4, 8], 'C6/9': [0, 4, 7, 9, 2], A5: [9, 4], Gadd9: [7, 11, 2, 9],
  'C7b9#11': [0, 4, 7, 10, 1, 6], 'F#m7b5/E': [6, 9, 0, 4], 'D♭9': [1, 5, 8, 11, 3], 'C7#5': [0, 4, 8, 10], Dm11: [2, 5, 9, 0, 4, 7]
};
Object.entries(PCS).forEach(([name, want]) => { const c = P.parse(name); same('reads ' + name, c && [...c.pcs].sort((a, b) => a - b), [...want].sort((a, b) => a - b)); });
same('C/E stands on E', P.parse('C/E').bass, 4);
['H', 'Cfoo', 'c', 'Am7x', '', 'C//E'].forEach(name => ok('refuses "' + name + '"', P.parse(name) === null));
refuses('a chart with an unknown chord', () => P({ chart: 'C | Hm' }));
refuses('an unknown voice', () => P({ chart: 'C', voice: 'kazoo' }));
refuses('an unknown pattern', () => P({ chart: 'C', pattern: 'polka' }));
refuses('an unknown key', () => P({ key: 'H major', chart: 'C' }));

/* ---- naming them ---- */
const roman = (key, chart) => P({ key, chart }).segments.map(s => s.numeral).join(' ');
same('two five one', roman('C major', 'Dm7 | G7 | Cmaj7'), 'ii7 V7 Imaj7');
same('secondary dominant', roman('C major', 'C | A7 | Dm7 | G7'), 'I V7/ii ii7 V7');
same('tritone substitute', roman('C major', 'Dm7 | Db7 | Cmaj7'), 'ii7 sub♭V7 Imaj7'.replace('sub♭V7', P.pretty('subV7')));
same('minor key', roman('A minor', 'Am | F | C | G'), 'i VI III VII');
same('beats and repeats', P.chart('Am7:3 E7:1 | % | C G', 4).map(c => c.beats), [3, 1, 3, 1, 2, 2]);

/* ---- voice leading ---- */
const moved = (a, b) => a.filter((m, i) => m !== b[i]).length;
const pairs = segs => segs.map((s, i) => [s, segs[(i + 1) % segs.length]]);
P({ key: 'A minor', chart: 'Am7 | Fmaj7 | Cmaj7 | G6' }).segments.forEach((s, i, all) => {
  const next = all[(i + 1) % all.length];
  ok('no voice leaps, round the corner included', s.notes.every((m, v) => Math.abs(m - next.notes[v]) <= 5), [s.notes, next.notes]);
});

/* ---- the deck ---- */
const source = fs.readFileSync(path.join(ROOT, 'assets/deck.js'), 'utf8');
const DECK = JSON.parse('[' + source.split('window.DECK = [\n')[1].split('\n];')[0] + ']');
const piece = {}, seg = {};
DECK.forEach(c => {
  const need = ['id', 'suit', 'name', 'key', 'tempo', 'chart', 'voice', 'bass', 'space', 'does', 'see', 'trap'].filter(k => !c[k]);
  same(c.id + ' has everything', need, []);
  ok(c.id + ' is told in a breath', c.does.length <= 170, c.does.length);
  let p; try { p = P(c); } catch (e) { ok(c.id + ' plays', false, e.message); return; }
  piece[c.id] = p; seg[c.id] = p.segments.filter(s => s.chord);
  if (c.voicings) same(c.id + ' has one voicing for each chord', c.voicings.length, seg[c.id].length);
  p.segments.forEach(s => {
    if (!s.chord) return;
    const odd = s.notes.filter(m => !s.chord.pcs.includes(mod(m, 12)));
    ok(c.id + ' ' + s.chord.symbol + ' holds only its own notes', !odd.length, odd.map(P.noteName));
    const has = new Set(s.notes.map(m => mod(m, 12)).concat(c.bass === 'none' ? [] : s.chord.bass));
    [s.chord.third, s.chord.seventh].forEach(x => { if (x !== null) ok(c.id + ' ' + s.chord.symbol + ' has the notes that name it', has.has(mod(s.chord.root + x, 12)), s.notes.map(P.noteName)); });
    ok(c.id + ' ' + s.chord.symbol + ' is in order and in range', s.notes.every((m, i) => m >= 40 && m <= 86 && (!i || m > s.notes[i - 1])) || c.voice === 'shepard', s.notes);
    ok(c.id + ' makes sound', p.events(s, 0).length > 0);
  });
  const seconds = p.beats * p.beat;
  ok(c.id + ' is a sensible length', seconds > 5 && seconds < 45, seconds);
  if (c.made) ok(c.id + ' was made into something that exists', fs.existsSync(path.join(ROOT, 'pieces', c.made + '.html')), c.made);
});
same('no two cards share an id', new Set(DECK.map(c => c.id)).size, DECK.length);

/* Each card's sentence, checked against the notes it plays. A new card needs no line here, but a claim about notes deserves one. */
const says = {
  'sinking-line': s => pairs(s).slice(0, 3).every(([a, b]) => moved(a.notes, b.notes) === 1 && b.notes[3] === a.notes[3] - 1),
  climb: s => pairs(s).slice(0, 3).every(([a, b]) => moved(a.notes, b.notes) === 1 && b.notes[2] === a.notes[2] + 1),
  droop: s => moved(s[1].notes, s[2].notes) === 1 && s[2].notes[3] === s[1].notes[3] - 1,
  late: s => [1, 3, 5, 7, 9, 11, 13].every(i => { const v = s[i].notes.findIndex((m, k) => m !== s[i + 1].notes[k]); return moved(s[i].notes, s[i + 1].notes) === 1 && s[i].notes[v] === s[i - 1].notes[v] && [1, 2].includes(s[i].notes[v] - s[i + 1].notes[v]); }),
  'smallest-step': s => pairs(s).every(([a, b]) => a.notes.reduce((sum, m, v) => sum + Math.abs(m - b.notes[v]), 0) === 1),
  'one-note-stays': s => s.length === 8 && s.every(x => x.notes[3] === s[0].notes[3]),
  weather: () => piece.weather.options.bass === 'D2',
  lament: s => s.slice(1).every((x, i) => mod(s[i].chord.bass - x.chord.bass, 12) === 1) && s.length === 6,
  'endless-stair': s => s.length === 12 && pairs(s).every(([a, b]) => mod(a.chord.root - b.chord.root, 12) === 1),
  banister: s => JSON.stringify(s.slice(0, 7).map(x => x.chord.bass)) === '[0,11,9,7,5,4,2]',
  andalusian: s => s[3].chord.root === 4 && s[3].chord.third === 4,
  'excuse-me': s => s.slice(0, 4).every((x, i) => s[i + 1].notes[0] === x.notes[0] + 1 && s[i + 1].notes[3] === x.notes[3] - 1 && s[i + 1].notes[1] === x.notes[1] && s[i + 1].notes[2] === x.notes[2]) &&
    mod(s[0].notes[0], 12) === mod(s[4].notes[3], 12) && mod(s[0].notes[3], 12) === mod(s[4].notes[0], 12),
  unfinished: s => s[3].chord.root === 4 && s[7].chord.root === 4,
  'palm-up': s => s[0].chord.third === 3 && s[7].chord.third === 4 && s[0].chord.root === s[7].chord.root,
  understudy: s => { const lead = P.parse('G7'), sub = s[1].chord; return sub.pcs.filter(x => lead.pcs.includes(x)).length === 2 && mod(sub.root - lead.root, 12) === 6; },
  'falling-fifths': s => pairs(s).every(([a, b]) => [6, 7].includes(mod(a.chord.root - b.chord.root, 12))),
  'three-homes': s => JSON.stringify([0, 2, 4].map(i => s[i].chord.root)) === '[11,7,3]' && [1, 3, 5].every(i => mod(s[i].chord.root - s[(i + 1) % 6].chord.root, 12) === 7),
  'twelve-bars': s => s.length === 12,
  'porch-swing': s => s.every(x => x.chord.pcs.every(pc => [2, 4, 5, 7, 9, 11, 0].includes(pc))) && s[1].chord.pcs.includes(11),
  'one-stair-too-many': s => s.every(x => !x.chord.pcs.includes(5)) && s.some(x => x.chord.pcs.includes(6)),
  scaffolding: s => s.every(x => x.notes.slice(1).every((m, i) => [5, 6].includes(m - x.notes[i]))),
  'deep-end': s => s.every(x => x.chord.pcs.every(pc => pc % 2 === 0)) && new Set(s.flatMap(x => x.chord.pcs)).size === 6,
  'inside-out': s => [0, 1, 2, 3].every(i => s[i].notes.every((m, v) => m + s[i + 4].notes[3 - v] === 127)),
  'two-radios': s => !s[0].chord.pcs.some(pc => s[1].chord.pcs.includes(pc)) && s[4].chord.pcs.length === 6 && s[0].chord.pcs.concat(s[1].chord.pcs).every(pc => s[4].chord.pcs.includes(pc)),
  'extra-chair': () => piece['extra-chair'].beats === 20,
  asleep: s => JSON.stringify(s.map(x => x.beats)) === '[3,5,3,5]',
  'all-day': s => s.length === 16 && s.every((x, i) => x.chord.symbol === s[i % 4].chord.symbol),
  'up-one-floor': s => [0, 1, 2].every(i => mod(s[i + 4].chord.root - s[i].chord.root, 12) === 1 && mod(s[i + 8].chord.root - s[i].chord.root, 12) === 2)
};
Object.entries(says).forEach(([id, test]) => { if (seg[id]) ok('"' + DECK.find(c => c.id === id).name + '" does what its card says', test(seg[id]), seg[id].map(s => s.chord.symbol + ':' + s.notes.join('.'))); });

console.log(DECK.length + ' cards, ' + count + ' checks, ' + (bad ? bad + ' failed' : 'all passed'));
process.exit(bad ? 1 : 0);
