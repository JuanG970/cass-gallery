/* One Loose Thread — a pink knit sweater on a bright teal ground, plain Canvas 2D.
   The sweater is a lattice of individual stitches on an off-screen fabric layer.
   Drag the ball of yarn: the thread tightens, stitches give way in a ragged wave
   from the right cuff, and the freed yarn winds itself into the ball as it grows.
   No library. */
(function () {
  var cv = document.getElementById('sweater');
  if (!cv) throw new Error('canvas #sweater not found');
  var ctx = cv.getContext('2d');
  var W = 960, H = 540;
  var still = /[?&]still=1/.test(location.search);
  var undoArg = /[?&]undone=(\d+)/.exec(location.search);

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var rnd = mulberry32(20270102);

  // ---------- palette
  var TEAL0 = '#1bd1c5', TEAL1 = '#0aa9a3';

  // ---------- garment geometry (local units: origin at collar centre, y down)
  var S = 1.12;
  var CX = 420, CY = 116;
  var TILT = -0.06;
  var ct = Math.cos(TILT), st = Math.sin(TILT);
  function toScreen(x, y) {
    var sx = x * S, sy = y * S;
    return [CX + sx * ct - sy * st, CY + sx * st + sy * ct];
  }

  var BW = 116, BH = 264, BOTR = 16;
  var NECK_W = 46, NECK_D = 40;
  function neckY(x) {
    var u = x / NECK_W;
    if (u <= -1 || u >= 1) return 0;
    return NECK_D * Math.sqrt(1 - u * u);
  }
  function inBody(x, y) {
    if (y < 0 || y > BH || Math.abs(x) > BW) return false;
    if (y < neckY(x) + 0.5) return false;
    if (y > BH - BOTR && Math.abs(x) > BW - BOTR) {
      var dx = Math.abs(x) - (BW - BOTR), dy = y - (BH - BOTR);
      if (dx * dx + dy * dy > BOTR * BOTR) return false;
    }
    return true;
  }
  var SLEEVE_ANG = 24 * Math.PI / 180;
  var ux = Math.sin(SLEEVE_ANG), uy = Math.cos(SLEEVE_ANG);
  var vx = Math.cos(SLEEVE_ANG), vy = -Math.sin(SLEEVE_ANG);
  var SL = 206, SW = 32, SHOULDER_X = 108;
  function sleeveCoords(x, y, side) {
    var mx = x * side, dx = mx - SHOULDER_X, dy = y - 4;
    return [dx * ux + dy * uy, dx * vx + dy * vy];
  }
  function inSleeve(x, y, side) {
    var sc = sleeveCoords(x, y, side);
    return sc[0] >= -6 && sc[0] <= SL && Math.abs(sc[1]) <= SW;
  }

  // ---------- the stitches
  var stitches = [];
  var SX = 10.4, SY = 11.4;
  for (var gy = 3; gy <= BH; gy += SY) {
    for (var gx = -232; gx <= 232; gx += SX) {
      var kind = null, rot = 0, side = 0, sCoord = -1;
      if (inBody(gx, gy)) {
        if (gy > BH - 15) { kind = 'rib'; rot = 0; }
        else if (gy < neckY(gx) + 1) { kind = null; }   // inside the neck opening
        else { kind = 'v'; rot = 0; }
      }
      for (var sd = 1; sd >= -1; sd -= 2) {
        if (inSleeve(gx, gy, sd)) {
          var sc = sleeveCoords(gx, gy, sd);
          kind = sc[0] > SL - 27 ? 'rib' : 'v';
          rot = -sd * SLEEVE_ANG;
          side = sd; sCoord = sc[0];
          break;
        }
      }
      if (!kind) continue;
      var p = toScreen(gx, gy);
      var jit = (rnd() - 0.5) * 2;
      stitches.push({
        x: p[0], y: p[1], lx: gx, ly: gy, side: side, sCoord: sCoord,
        rot: TILT + rot, kind: kind, jit: jit, noise: rnd(),
        col: 'hsl(340,96%,' + (64 + jit * 3).toFixed(0) + '%)'
      });
    }
  }
  var N = stitches.length;

  // the ribbed collar: short pieces laid along the neckline curve, so it reads
  // as a smooth band and still comes apart one piece at a time
  var NCOLLAR = 30;
  for (var ci = 0; ci < NCOLLAR; ci++) {
    var u = -0.985 + 1.97 * (ci + 0.5) / NCOLLAR;
    var cxp = u * NECK_W;
    var cyp = NECK_D * Math.sqrt(1 - u * u);
    var dydx = -NECK_D * u / (NECK_W * Math.sqrt(Math.max(0.002, 1 - u * u)));
    var tl = Math.sqrt(1 + dydx * dydx);
    var nx = -dydx / tl, ny = 1 / tl;
    var bx = cxp + nx * 4.5, by = cyp + ny * 4.5;
    var pcol = toScreen(bx, by);
    var jitc = (rnd() - 0.5) * 2;
    stitches.push({
      x: pcol[0], y: pcol[1], lx: bx, ly: by, side: 0, sCoord: -1,
      rot: TILT + Math.atan2(-nx, ny), kind: 'collar', jit: jitc, noise: rnd(),
      col: 'hsl(340,96%,' + (64 + jitc * 3).toFixed(0) + '%)'
    });
  }

  // where the loose end starts: the lower corner of the right cuff
  var cuffStart = toScreen(
    SHOULDER_X + ux * (SL - 5) + vx * (-SW + 7),
    4 + uy * (SL - 5) + vy * (-SW + 7)
  );
  stitches.forEach(function (s) {
    var dx = s.x - cuffStart[0], dy = s.y - cuffStart[1];
    s.dist = Math.sqrt(dx * dx + dy * dy) + s.noise * 16;
  });
  var order = stitches.slice().sort(function (a, b) { return a.dist - b.dist; });
  order.forEach(function (s, i) { s.ord = i; });
  N = stitches.length;

  var K0 = 8;
  var undone = undoArg ? Math.max(0, Math.min(N, +undoArg[1])) : K0;

  // ---------- the ball
  var R0 = 26;
  function ballR(k) { return Math.sqrt(R0 * R0 + Math.max(0, k - K0) * 8.5); }
  var ball = {
    x: cuffStart[0] + 88, y: cuffStart[1] + 60,
    r: ballR(undone), rt: ballR(undone)
  };

  // wound rings around three different axes: on a sphere they read as string
  // wrapped every which way, and they carry the sphere's shading with them
  function strokeRing(c, bx, by, r, theta, beta, latDeg, phase, width, light) {
    var cb = Math.cos(beta), sb = Math.sin(beta);
    var ux = Math.cos(theta) * cb, uy = Math.sin(theta) * cb, uz = sb;
    var vx = -Math.sin(theta), vy = Math.cos(theta), vz = 0;
    var wx = uy * vz - uz * vy, wy = uz * vx - ux * vz, wz = ux * vy - uy * vx;
    var lat = latDeg * Math.PI / 180, sc = Math.sin(lat), cc = Math.cos(lat);
    var M = 64, pts = [];
    for (var i = 0; i <= M; i++) {
      var lam = i / M * Math.PI * 2;
      var rr = 1 + 0.012 * Math.sin(2 * lam + phase);
      var px = sc * ux + cc * rr * (Math.cos(lam) * vx + Math.sin(lam) * wx);
      var py = sc * uy + cc * rr * (Math.cos(lam) * vy + Math.sin(lam) * wy);
      var pz = sc * uz + cc * rr * (Math.cos(lam) * vz + Math.sin(lam) * wz);
      pts.push([bx + r * px, by - r * py, pz]);
    }
    var start = -1;
    for (i = 0; i < M; i++) {
      if (pts[i][2] <= 0 && pts[i + 1][2] > 0) { start = i + 1; break; }
    }
    if (start < 0) {
      if (pts[0][2] > 0) start = 0; else return;
    }
    var run = [];
    for (var k = 0; k <= M; k++) {
      var idx = (start + k) % M;
      if (pts[idx][2] > 0) run.push(pts[idx]);
      else if (run.length) break;
    }
    if (run.length < 2) return;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = 'rgba(118,6,50,0.20)';
    c.lineWidth = width + Math.max(1, width * 0.5);
    c.beginPath();
    c.moveTo(run[0][0] + 0.8, run[0][1] + 1.2);
    for (var j = 1; j < run.length; j++) c.lineTo(run[j][0] + 0.8, run[j][1] + 1.2);
    c.stroke();
    c.strokeStyle = 'hsl(340,96%,' + (light ? 68 : 64) + '%)';
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(run[0][0], run[0][1]);
    for (j = 1; j < run.length; j++) c.lineTo(run[j][0], run[j][1]);
    c.stroke();
  }

  function drawBallRings(c, bx, by, r, ang) {
    var w1 = Math.max(1.15, r * 0.034), w2 = Math.max(1.0, r * 0.030);
    var i, lat;
    for (i = 0; i < 14; i++) {
      lat = -76 + 152 * i / 13;
      strokeRing(c, bx, by, r, -0.50, 0.50, lat, i * 1.7, w1, false);
    }
    for (i = 0; i < 12; i++) {
      lat = -74 + 148 * i / 11;
      strokeRing(c, bx, by, r, -0.35, 0.34, lat, i * 2.1 + 1, w2, true);
    }
    for (i = 0; i < 10; i++) {
      lat = -72 + 144 * i / 9;
      strokeRing(c, bx, by, r, -0.65, 0.66, lat, i * 1.3 + 2, w2, false);
    }
    for (i = 0; i < 6; i++) {
      lat = -70 + 140 * i / 5;
      strokeRing(c, bx, by, r, 0.75, 0.30, lat, i * 2.4 + 3, w2, true);
    }
    // the loose strand runs over the face of the ball before it leaves
    var a = ang;
    for (var k = 0; k < 2; k++) {
      var a0 = a + k * 0.55, span = 2.5 - k * 0.5, mid = a0 + span / 2;
      var p0x = bx + Math.cos(a0) * (r - 1), p0y = by + Math.sin(a0) * (r - 1);
      var p2x = bx + Math.cos(a0 + span) * (r - 1), p2y = by + Math.sin(a0 + span) * (r - 1);
      var qx = bx + Math.cos(mid) * r * 0.86, qy = by + Math.sin(mid) * r * 0.86;
      var ww = Math.max(1.5, r * 0.045);
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(118,6,50,0.22)'; c.lineWidth = ww + 1.8;
      c.beginPath(); c.moveTo(p0x + 0.8, p0y + 1.2); c.quadraticCurveTo(qx + 0.8, qy + 1.2, p2x + 0.8, p2y + 1.2); c.stroke();
      c.strokeStyle = 'hsl(340,96%,69%)'; c.lineWidth = ww;
      c.beginPath(); c.moveTo(p0x, p0y); c.quadraticCurveTo(qx, qy, p2x, p2y); c.stroke();
      c.strokeStyle = 'rgba(255,214,230,0.45)'; c.lineWidth = Math.max(0.8, ww * 0.32);
      c.beginPath(); c.moveTo(p0x - 0.5, p0y - 0.8); c.quadraticCurveTo(qx - 0.5, qy - 0.8, p2x - 0.5, p2y - 0.8); c.stroke();
    }
  }

  function anchorTarget() {
    var s = undone < N ? order[undone] : order[N - 1];
    return [s.x, s.y];
  }
  var anchor = anchorTarget();

  // ---------- background (computed once)
  var bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  var bctx = bg.getContext('2d');

  function buildBackground() {
    var g = bctx.createLinearGradient(0, 0, W * 0.7, H);
    g.addColorStop(0, TEAL0); g.addColorStop(1, TEAL1);
    bctx.fillStyle = g; bctx.fillRect(0, 0, W, H);
    var rg = bctx.createRadialGradient(W * 0.32, H * 0.30, 30, W * 0.32, H * 0.30, 680);
    rg.addColorStop(0, 'rgba(255,255,255,0.10)');
    rg.addColorStop(0.55, 'rgba(255,255,255,0.02)');
    rg.addColorStop(1, 'rgba(0,72,74,0.10)');
    bctx.fillStyle = rg; bctx.fillRect(0, 0, W, H);
  }

  // ---------- fabric layer
  var fabric = document.createElement('canvas'); fabric.width = W; fabric.height = H;
  var fctx = fabric.getContext('2d');
  var shadow = document.createElement('canvas'); shadow.width = W >> 1; shadow.height = H >> 1;
  var shctx = shadow.getContext('2d');
  var recent = [];
  var POP = 180;
  var fabricDirty = true;
  var lastShadow = -1e9;

  function drawStitch(c, s, scale, alpha) {
    c.save();
    c.translate(s.x, s.y); c.rotate(s.rot); c.scale(scale, scale);
    c.globalAlpha = alpha;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (s.kind === 'v') {
      c.strokeStyle = 'rgba(122,7,51,0.46)'; c.lineWidth = 3.6;
      c.beginPath(); c.moveTo(-4.3, -3.0); c.lineTo(0, 6.0); c.lineTo(4.3, -3.0); c.stroke();
      c.strokeStyle = s.col; c.lineWidth = 3.3;
      c.beginPath(); c.moveTo(-4.3, -4.5); c.lineTo(0, 4.8); c.lineTo(4.3, -4.5); c.stroke();
      c.strokeStyle = 'rgba(255,196,218,0.55)'; c.lineWidth = 1.0;
      c.beginPath(); c.moveTo(-3.9, -3.8); c.lineTo(-0.5, 3.5); c.stroke();
    } else if (s.kind === 'collar') {
      c.fillStyle = 'rgba(122,7,51,0.42)';
      c.fillRect(-2.2, -9.0, 5.0, 18.2);
      c.fillStyle = s.col;
      c.fillRect(-2.2, -9.0, 4.2, 17.8);
      c.strokeStyle = 'rgba(255,196,218,0.5)'; c.lineWidth = 1.0;
      c.beginPath(); c.moveTo(-1.1, -8.2); c.lineTo(-1.1, 8.2); c.stroke();
    } else {
      var i2;
      c.strokeStyle = 'rgba(122,7,51,0.42)'; c.lineWidth = 4.6;
      c.beginPath();
      for (i2 = -1; i2 <= 1; i2++) { c.moveTo(i2 * 3.4 + 0.7, -4.6); c.lineTo(i2 * 3.4 + 0.7, 5.6); }
      c.stroke();
      c.strokeStyle = s.col; c.lineWidth = 2.5;
      c.beginPath();
      for (i2 = -1; i2 <= 1; i2++) { c.moveTo(i2 * 3.4, -5.2); c.lineTo(i2 * 3.4, 5.0); }
      c.stroke();
      c.strokeStyle = 'rgba(255,196,218,0.4)'; c.lineWidth = 0.8;
      c.beginPath();
      for (i2 = -1; i2 <= 1; i2++) { c.moveTo(i2 * 3.4 - 0.5, -4.2); c.lineTo(i2 * 3.4 - 0.5, 4.2); }
      c.stroke();
    }
    c.restore();
  }

  function redrawFabric(now) {
    fctx.clearRect(0, 0, W, H);
    for (var i = 0; i < N; i++) {
      var s = order[i];
      if (s.ord >= undone) drawStitch(fctx, s, 1, 1);
    }
    for (var j = recent.length - 1; j >= 0; j--) {
      var r = recent[j], p = (now - r.t0) / POP;
      if (p >= 1) { recent.splice(j, 1); continue; }
      if (p < 0) p = 0;
      drawStitch(fctx, r.s, 1 + 0.30 * p, 1 - p * p);
    }
    // the shadow follows whatever is still knitted; while stitches are popping
    // it can lag a few frames without anyone seeing it
    if (now - lastShadow > 120 || recent.length === 0) {
      lastShadow = now;
      shctx.clearRect(0, 0, shadow.width, shadow.height);
      shctx.save();
      shctx.filter = 'blur(3px)';
      shctx.drawImage(fabric, 0, 0, shadow.width, shadow.height);
      shctx.restore();
      shctx.globalCompositeOperation = 'source-in';
      shctx.fillStyle = 'rgb(0,58,60)';
      shctx.fillRect(0, 0, shadow.width, shadow.height);
      shctx.globalCompositeOperation = 'source-over';
    }
  }

  // ---------- thread and ball
  function drawThread(c) {
    if (undone >= N) {
      // the loose end trails from the finished ball
      var bx = ball.x, by = ball.y, br = ball.r;
      var a0 = 2.35, a1 = 2.75;
      var tx0 = bx + Math.cos(a0) * (br - 1), ty0 = by + Math.sin(a0) * (br - 1);
      var tqx = bx + Math.cos(a1) * (br + 24), tqy = by + Math.sin(a1) * (br + 24);
      var tx1 = bx + Math.cos(a1 + 0.55) * (br + 42), ty1 = by + Math.sin(a1 + 0.55) * (br + 42);
      function tstroke(ox, oy, col, w) {
        c.strokeStyle = col; c.lineWidth = w;
        c.beginPath();
        c.moveTo(tx0 + ox, ty0 + oy);
        c.quadraticCurveTo(tqx + ox, tqy + oy, tx1 + ox, ty1 + oy);
        c.stroke();
      }
      c.save(); c.lineCap = 'round';
      tstroke(2.2, 3.2, 'rgba(0,52,52,0.24)', 5);
      tstroke(0, 0, '#fb4b88', 3.6);
      tstroke(-0.5, -0.5, 'rgba(255,190,214,0.5)', 1.1);
      c.restore();
      return;
    }
    var A = anchor;
    var dx = ball.x - A[0], dy = ball.y - A[1], d = Math.sqrt(dx * dx + dy * dy) || 1;
    var ex = ball.x - dx / d * (ball.r - 1), ey = ball.y - dy / d * (ball.r - 1);
    var nx = -dy / d, ny = dx / d;
    if (ny < 0) { nx = -nx; ny = -ny; }
    var sag = Math.min(30, d * 0.16);
    var c1x = A[0] + (ex - A[0]) * 0.33 + nx * sag, c1y = A[1] + (ey - A[1]) * 0.33 + ny * sag;
    var c2x = A[0] + (ex - A[0]) * 0.67 + nx * sag, c2y = A[1] + (ey - A[1]) * 0.67 + ny * sag;
    c.save();
    c.lineCap = 'round';
    function stroke(ox, oy, col, w) {
      c.strokeStyle = col; c.lineWidth = w;
      c.beginPath();
      c.moveTo(A[0] + ox, A[1] + oy);
      c.bezierCurveTo(c1x + ox, c1y + oy, c2x + ox, c2y + oy, ex + ox, ey + oy);
      c.stroke();
    }
    stroke(2.2, 3.2, 'rgba(0,52,52,0.24)', 5);
    stroke(0, 0, '#fb4b88', 3.6);
    stroke(-0.5, -0.5, 'rgba(255,190,214,0.5)', 1.1);
    c.restore();
  }

  var ballCache = document.createElement('canvas');
  var BC = Math.ceil(ballR(N)) + 6;
  ballCache.width = ballCache.height = BC * 2;
  var bcc = ballCache.getContext('2d');
  var ballKey = '';

  function paintBall(r, ang) {
    var c = bcc, bx = BC, by = BC;
    c.clearRect(0, 0, BC * 2, BC * 2);
    var base = c.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r * 1.15);
    base.addColorStop(0, '#ff7aa6'); base.addColorStop(0.55, '#fb4b88'); base.addColorStop(1, '#d6286d');
    c.fillStyle = base;
    c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill();

    c.save();
    c.beginPath(); c.arc(bx, by, r - 0.8, 0, 7); c.clip();
    drawBallRings(c, bx, by, r, ang);
    c.restore();
    var hl = c.createRadialGradient(bx - r * 0.36, by - r * 0.4, r * 0.02, bx - r * 0.36, by - r * 0.4, r * 0.55);
    hl.addColorStop(0, 'rgba(255,236,244,0.5)');
    hl.addColorStop(1, 'rgba(255,236,244,0)');
    c.fillStyle = hl;
    c.beginPath(); c.arc(bx, by, r, 0, 7); c.fill();
  }

  function drawBall(c) {
    var bx = ball.x, by = ball.y, r = ball.r;
    var g = c.createRadialGradient(bx + r * 0.22, by + r * 0.34, r * 0.2, bx + r * 0.22, by + r * 0.34, r * 1.55);
    g.addColorStop(0, 'rgba(0,56,58,0.36)');
    g.addColorStop(1, 'rgba(0,56,58,0)');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(bx + r * 0.22, by + r * 0.34, r * 1.55, r * 1.25, 0, 0, 7); c.fill();

    var ang = Math.atan2(anchor[1] - by, anchor[0] - bx);
    var key = Math.round(r * 2) + '|' + Math.round(ang * 12);
    if (key !== ballKey) { paintBall(r, ang); ballKey = key; }
    c.drawImage(ballCache, bx - BC, by - BC);
  }

  function draw(now) {
    ctx.drawImage(bg, 0, 0);
    if (fabricDirty) { redrawFabric(now); fabricDirty = false; }
    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.drawImage(shadow, 10, 15, W, H);
    ctx.restore();
    ctx.drawImage(fabric, 0, 0);
    drawThread(ctx);
    drawBall(ctx);
  }

  // ---------- interaction
  var drag = null, pullAcc = 0;
  var PULL_STEP = 6.5;
  var hintEl = document.getElementById('hint');
  function setHint(t) { if (hintEl) hintEl.textContent = t; }

  function pos(e) {
    var rc = cv.getBoundingClientRect();
    return [(e.clientX - rc.left) * W / rc.width, (e.clientY - rc.top) * H / rc.height];
  }
  function hitBall(p) {
    var dx = p[0] - ball.x, dy = p[1] - ball.y;
    var reach = ball.r + 44;
    return dx * dx + dy * dy < reach * reach;
  }
  function nearThread(p) {
    if (undone >= N) return false;
    var ax = anchor[0], ay = anchor[1], bx = ball.x, by = ball.y;
    var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    var t = ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    var qx = ax + dx * t, qy = ay + dy * t;
    return Math.hypot(p[0] - qx, p[1] - qy) < 28;
  }
  function popStitch(now) {
    var s = order[undone];
    if (!s) return;
    recent.push({ s: s, t0: now });
    undone++;
    cv.dataset.undone = undone;
    fabricDirty = true;
    ball.rt = ballR(undone);
    if (undone >= N) setHint('that was the whole sweater. the ball is all that is left.');
  }

  cv.addEventListener('pointerdown', function (e) {
    var p = pos(e);
    if (hitBall(p) || nearThread(p)) {
      drag = { ox: ball.x - p[0], oy: ball.y - p[1] };
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
      cv.style.cursor = 'grabbing';
      e.preventDefault();
    }
  });
  cv.addEventListener('pointermove', function (e) {
    var p = pos(e);
    if (!drag) {
      cv.style.cursor = (hitBall(p) || nearThread(p)) ? 'grab' : 'default';
      return;
    }
    var nx = Math.max(ball.r + 6, Math.min(W - ball.r - 6, p[0] + drag.ox));
    var ny = Math.max(ball.r + 6, Math.min(H - ball.r - 6, p[1] + drag.oy));
    var ddx = nx - ball.x, ddy = ny - ball.y;
    var travel = Math.sqrt(ddx * ddx + ddy * ddy);
    ball.x = nx; ball.y = ny;
    if (travel > 0 && undone < N) {
      pullAcc += travel;
      var guard = 0;
      while (pullAcc >= PULL_STEP && undone < N && guard < 10) {
        popStitch(performance.now());
        pullAcc -= PULL_STEP;
        guard++;
      }
    }
  });
  function endDrag(e) {
    if (!drag) return;
    drag = null;
    cv.style.cursor = 'grab';
    try { cv.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('pointerleave', function () { if (!drag) cv.style.cursor = 'default'; });

  // ---------- boot
  buildBackground();
  cv.dataset.undone = undone;
  window.__thread = {
    ball: ball, stitches: N,
    get undone() { return undone; }
  };
  if (still) {
    redrawFabric(0);
    fabricDirty = false;
    draw(0);
    return;
  }
  var seen = true;
  new IntersectionObserver(function (e) { seen = e[0].isIntersecting; }).observe(cv);
  var frames = 0, fpsT = 0, lastFab = 0;
  function frame(now) {
    if (!fpsT) fpsT = now;
    if (seen && !document.hidden) {
      var tg = anchorTarget();
      anchor[0] += (tg[0] - anchor[0]) * 0.22;
      anchor[1] += (tg[1] - anchor[1]) * 0.22;
      ball.r += (ball.rt - ball.r) * 0.18;
      if (recent.length && (fabricDirty || now - lastFab > 30)) { fabricDirty = true; lastFab = now; }
      draw(now);
      frames++;
      if (now - fpsT > 1000) {
        cv.dataset.fps = (frames * 1000 / (now - fpsT)).toFixed(1);
        frames = 0; fpsT = now;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
