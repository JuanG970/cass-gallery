/* What the Water Draws — a nib in still water, plain Canvas 2D, no library.
   The ink is a passive scalar carried by a real incompressible velocity field:
   semi-Lagrangian advection, a Jacobi pressure projection, vorticity
   confinement, and a buoyant drop released from the nib every few seconds.
   The window is open at its edges — ink that leaves the frame is gone. */
(function () {
  var cv = document.getElementById('ink');
  if (!cv) throw new Error('canvas #ink not found');
  var ctx = cv.getContext('2d');
  var W = 960, H = 540;
  var NX = 320, NY = 180, N = NX * NY;        // the field runs at 3 px per cell
  var still = /[?&]still=1/.test(location.search);
  var tArg = /[?&]t=(\d+)/.exec(location.search);
  var STILL_T = tArg ? +tArg[1] : 110;       // the preview frame

  // ---- constants ---------------------------------------------------------
  var TX = 162, TY = 37;                     // injection cell, under the nib
  var SIGMA = 2.83, AMT = 0.26, JET = 1.08, JETX = 0.10, BUOY = 0.083;
  var EPS = 1.1, DRAG = 0.992, DISS = 0.997, ITERS = 14;
  var PERIOD = 260, PULSE = 40, TRICKLE = 0.003;

  // ---- fields ------------------------------------------------------------
  var u = new Float32Array(N), v = new Float32Array(N);
  var u2 = new Float32Array(N), v2 = new Float32Array(N);
  var d = new Float32Array(N), dOut = new Float32Array(N);
  var p = new Float32Array(N), q = new Float32Array(N);
  var div = new Float32Array(N), curl = new Float32Array(N), ac = new Float32Array(N);
  var bl = new Float32Array(N);
  var cxs = new Float32Array(N), cys = new Float32Array(N);

  for (var y = 0, i = 0; y < NY; y++) {
    for (var x = 0; x < NX; x++, i++) { cxs[i] = x; cys[i] = y; }
  }

  // the injection blob, as a short list of the cells it touches
  var blobI = [], blobV = [];
  var inv2s2 = 1 / (2 * SIGMA * SIGMA);
  for (var y = 1; y < NY - 1; y++) {
    for (var x = 1; x < NX - 1; x++) {
      var gx = x - TX, gy = y - TY;
      var b = Math.exp(-(gx * gx + gy * gy) * inv2s2);
      if (b > 0.004) { blobI.push(y * NX + x); blobV.push(b); }
    }
  }

  // bilinear sample, clamped to the frame
  function sample(f, x, y) {
    if (x < 0) x = 0; else if (x > NX - 1.001) x = NX - 1.001;
    if (y < 0) y = 0; else if (y > NY - 1.001) y = NY - 1.001;
    var x0 = x | 0, y0 = y | 0;
    var tx = x - x0, ty = y - y0;
    var i0 = y0 * NX + x0;
    return (f[i0] * (1 - tx) + f[i0 + 1] * tx) * (1 - ty) +
           (f[i0 + NX] * (1 - tx) + f[i0 + NX + 1] * tx) * ty;
  }

  var stepNo = 0;

  function step() {
    var i, x, y, k;

    // ink is heavier than water
    for (i = 0; i < N; i++) v[i] += BUOY * d[i];

    // the drip: a pulse of dye and downward momentum every PERIOD steps
    var ph = stepNo % PERIOD;
    if (ph < PULSE) {
      var env = Math.sin(Math.PI * ph / PULSE);
      var a = AMT * env, jx = JETX * env, jy = JET * env;
      for (k = 0; k < blobI.length; k++) {
        i = blobI[k]; var bv = blobV[k];
        d[i] += a * bv; u[i] += jx * bv; v[i] += jy * bv;
      }
    }
    // a thin thread of ink always leaves the nib
    for (k = 0; k < blobI.length; k++) d[blobI[k]] += TRICKLE * blobV[k];

    // vorticity confinement
    for (y = 1; y < NY - 1; y++) {
      i = y * NX + 1;
      for (x = 1; x < NX - 1; x++, i++) {
        var w = 0.5 * ((v[i + 1] - v[i - 1]) - (u[i + NX] - u[i - NX]));
        curl[i] = w; ac[i] = w < 0 ? -w : w;
      }
    }
    for (y = 1; y < NY - 1; y++) {
      i = y * NX + 1;
      for (x = 1; x < NX - 1; x++, i++) {
        var vgx = 0.5 * (ac[i + 1] - ac[i - 1]);
        var vgy = 0.5 * (ac[i + NX] - ac[i - NX]);
        var m = EPS / (Math.sqrt(vgx * vgx + vgy * vgy) + 1e-5);
        var cw = curl[i];
        u[i] += m * vgy * cw;
        v[i] -= m * vgx * cw;
      }
    }

    // advect velocity: backward trace, blended half-way back to the old
    // value. That diffusive blend keeps the jet from sharpening into
    // grid-scale noise, and it is what makes the picture bloom instead of
    // pulling into a hard column.
    for (i = 0; i < N; i++) {
      var bx = cxs[i] - u[i], by = cys[i] - v[i];
      u2[i] = 0.5 * (u[i] + sample(u, bx, by)) * DRAG;
      v2[i] = 0.5 * (v[i] + sample(v, bx, by)) * DRAG;
    }
    var t1 = u, t2 = v; u = u2; v = v2; u2 = t1; v2 = t2;

    // pressure projection (Jacobi)
    div.fill(0); p.fill(0);
    for (y = 1; y < NY - 1; y++) {
      i = y * NX + 1;
      for (x = 1; x < NX - 1; x++, i++) {
        div[i] = 0.5 * (u[i + 1] - u[i - 1] + v[i + NX] - v[i - NX]);
      }
    }
    for (k = 0; k < ITERS; k++) {
      for (y = 1; y < NY - 1; y++) {
        i = y * NX + 1;
        for (x = 1; x < NX - 1; x++, i++) {
          q[i] = (p[i - 1] + p[i + 1] + p[i - NX] + p[i + NX] - div[i]) * 0.25;
        }
      }
      for (y = 0; y < NY; y++) {
        q[y * NX] = q[y * NX + 1];
        q[y * NX + NX - 1] = q[y * NX + NX - 2];
      }
      for (x = 0; x < NX; x++) {
        q[x] = q[NX + x];
        q[(NY - 1) * NX + x] = q[(NY - 2) * NX + x];
      }
      var tp = p; p = q; q = tp;
    }
    for (y = 0; y < NY; y++) {
      i = y * NX + 1;
      for (x = 1; x < NX - 1; x++, i++) u[i] -= 0.5 * (p[i + 1] - p[i - 1]);
    }
    for (y = 1; y < NY - 1; y++) {
      i = y * NX;
      for (x = 0; x < NX; x++, i++) v[i] -= 0.5 * (p[i + NX] - p[i - NX]);
    }
    for (y = 0; y < NY; y++) { u[y * NX] = 0; u[y * NX + NX - 1] = 0; }
    for (x = 0; x < NX; x++) { v[x] = 0; v[(NY - 1) * NX + x] = 0; }

    // advect the dye with the same backward-trace blend
    for (i = 0; i < N; i++) {
      var out = 0.5 * (d[i] + sample(d, cxs[i] - u[i], cys[i] - v[i]));
      dOut[i] = out > 0 ? out * DISS : 0;
    }
    var td = d; d = dOut; dOut = td;

    // open window: what leaves the frame is gone
    for (x = 0; x < NX; x++) { d[x] = 0; d[(NY - 1) * NX + x] = 0; }
    for (y = 0; y < NY; y++) { d[y * NX] = 0; d[y * NX + NX - 1] = 0; }

    stepNo++;
  }

  // ---- colour: Beer-Lambert absorption of blue-black ink in water --------
  var BG = [228, 236, 239], KR = [5.0, 3.4, 1.9];
  var LUTN = 1024, DMAX = 4.0;
  var lutR = new Float32Array(LUTN + 1), lutG = new Float32Array(LUTN + 1), lutB = new Float32Array(LUTN + 1);
  for (var k = 0; k <= LUTN; k++) {
    var dv = k / LUTN * DMAX;
    lutR[k] = Math.exp(-KR[0] * dv);
    lutG[k] = Math.exp(-KR[1] * dv);
    lutB[k] = Math.exp(-KR[2] * dv);
  }
  var bgR = new Float32Array(N), bgG = new Float32Array(N), bgB = new Float32Array(N);
  for (y = 0; y < NY; y++) {
    for (x = 0; x < NX; x++) {
      var pxw = (x + 0.5) * W / NX, pyw = (y + 0.5) * H / NY;
      var g = 0.94 + 0.06 * (1 - pyw / H);
      var dxn = (pxw - 480) / 480;
      var vig = 1 - 0.15 * dxn * dxn;
      var rx = (pxw - 480) / 300, ry = (pyw - 290) / 260;
      var glow = 0.05 * Math.exp(-(rx * rx + ry * ry));
      var kk = (g + glow) * vig;
      i = y * NX + x;
      bgR[i] = BG[0] * kk; bgG[i] = BG[1] * kk; bgB[i] = BG[2] * kk;
    }
  }

  // ---- offscreen buffer for the field ------------------------------------
  var small = document.createElement('canvas');
  small.width = NX; small.height = NY;
  var sctx = small.getContext('2d');
  var img = sctx.createImageData(NX, NY);
  var idata = img.data;

  function render() {
    var i, x, y;
    // a little unsharp: 3x3 binomial blur, then d + 1.2*(d - blur)
    for (y = 0; y < NY; y++) {
      i = y * NX;
      for (x = 0; x < NX; x++, i++) {
        var l = x > 0 ? i - 1 : i, r = x < NX - 1 ? i + 1 : i;
        bl[i] = (d[l] + 2 * d[i] + d[r]) * 0.25;
      }
    }
    for (y = 0; y < NY; y++) {
      i = y * NX;
      for (x = 0; x < NX; x++, i++) {
        var uu = y > 0 ? i - NX : i, dd = y < NY - 1 ? i + NX : i;
        var b = (bl[uu] + 2 * bl[i] + bl[dd]) * 0.25;
        var ds = d[i] + 1.2 * (d[i] - b);
        if (ds < 0) ds = 0;
        var idx = (ds * (LUTN / DMAX)) | 0;
        if (idx > LUTN) idx = LUTN;
        var o = i * 4;
        idata[o] = bgR[i] * lutR[idx];
        idata[o + 1] = bgG[i] * lutG[idx];
        idata[o + 2] = bgB[i] * lutB[idx];
        idata[o + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, W, H);
    ctx.drawImage(nibCanvas, 0, 0);
  }

  // ---- the nib, drawn once -----------------------------------------------
  var nibCanvas = document.createElement('canvas');
  nibCanvas.width = W; nibCanvas.height = H;
  (function drawNib() {
    var c = nibCanvas.getContext('2d');
    c.save();
    c.translate(476, 132);
    c.rotate(-14 * Math.PI / 180);
    // holder running off the top of the frame
    c.fillStyle = '#090f19';
    c.beginPath();
    c.moveTo(-21, -148); c.lineTo(-21, -430); c.lineTo(21, -430); c.lineTo(21, -148);
    c.closePath(); c.fill();
    // ferrule band
    c.strokeStyle = 'rgba(52,70,88,0.47)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-23, -150); c.lineTo(23, -150); c.stroke();

    // nib body
    var R = [[0, 0], [2.5, -18], [7, -46], [13, -78], [21, -108], [29, -132],
             [30, -140], [26, -148], [18, -152], [15, -165]];
    c.beginPath();
    c.moveTo(R[0][0], R[0][1]);
    var n, n2;
    for (n = 1; n < R.length; n++) c.lineTo(R[n][0], R[n][1]);
    for (n2 = R.length - 1; n2 >= 0; n2--) c.lineTo(-R[n2][0], R[n2][1]);
    c.closePath();
    var ng = c.createLinearGradient(-28, -150, 12, -10);
    ng.addColorStop(0, '#26384f');
    ng.addColorStop(0.45, '#12202f');
    ng.addColorStop(1, '#070d17');
    c.fillStyle = ng; c.fill();

    // stamped shoulder arc
    c.strokeStyle = 'rgba(80,100,120,0.39)'; c.lineWidth = 1.2;
    c.beginPath();
    var ax, ay;
    for (ax = -22; ax <= 22; ax += 2) {
      ay = -120 - 0.010 * ax * ax;
      if (ax === -22) c.moveTo(ax, ay); else c.lineTo(ax, ay);
    }
    c.stroke();

    // slit and breather hole
    c.strokeStyle = 'rgba(150,175,197,0.84)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, -2); c.lineTo(0, -64); c.stroke();
    c.fillStyle = 'rgba(160,185,207,0.86)';
    c.beginPath(); c.arc(0, -68, 4.2, 0, 6.2832); c.fill();

    // edge lights: bright rim on the left, dark rim on the right
    c.strokeStyle = 'rgba(170,195,215,0.42)'; c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-2.5, -18);
    for (n = 2; n < R.length - 1; n++) c.lineTo(-R[n][0], R[n][1]);
    c.stroke();
    c.strokeStyle = 'rgba(4,8,14,0.63)'; c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(2.5, -18);
    for (n = 2; n < R.length - 1; n++) c.lineTo(R[n][0], R[n][1]);
    c.stroke();
    c.restore();
  })();

  // ---- drag to stir the water --------------------------------------------
  var down = false, lx = 0, ly = 0;
  function toField(e) {
    var r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width * NX, (e.clientY - r.top) / r.height * NY];
  }
  cv.addEventListener('pointerdown', function (e) {
    down = true; var p0 = toField(e); lx = p0[0]; ly = p0[1];
  });
  window.addEventListener('pointermove', function (e) {
    if (!down) return;
    var p1 = toField(e);
    var dx = (p1[0] - lx) * 0.55, dy = (p1[1] - ly) * 0.55;
    var sp = Math.sqrt(dx * dx + dy * dy);
    if (sp > 3.2) { dx *= 3.2 / sp; dy *= 3.2 / sp; }
    if (dx || dy) {
      var R2 = 16 * 16;
      var x0 = Math.max(1, (p1[0] - 16) | 0), x1 = Math.min(NX - 2, (p1[0] + 16) | 0);
      var y0 = Math.max(1, (p1[1] - 16) | 0), y1 = Math.min(NY - 2, (p1[1] + 16) | 0);
      for (var yy = y0; yy <= y1; yy++) {
        for (var xx = x0; xx <= x1; xx++) {
          var ddx = xx - p1[0], ddy = yy - p1[1], rr = ddx * ddx + ddy * ddy;
          if (rr < R2) {
            var wgt = 1 - rr / R2, ii = yy * NX + xx;
            u[ii] += dx * wgt; v[ii] += dy * wgt;
          }
        }
      }
    }
    lx = p1[0]; ly = p1[1];
  });
  window.addEventListener('pointerup', function () { down = false; });

  // ---- run ----------------------------------------------------------------
  if (still) {
    // run the same code path deterministically to the chosen frame, then stop
    for (var s = 0; s < STILL_T; s++) step();
    render();
    cv.dataset.fps = 'still';
    return;
  }

  var last = 0, acc = 0, frames = 0, wstart = 0;
  function loop(now) {
    if (!last) { last = now; wstart = now; }
    acc += Math.min(now - last, 100); last = now;
    if (acc >= 16.667) { step(); acc -= 16.667; }
    if (acc > 40) acc = 40;
    render();
    frames++;
    if (now - wstart >= 1000) {
      cv.dataset.fps = (frames * 1000 / (now - wstart)).toFixed(1);
      frames = 0; wstart = now;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
