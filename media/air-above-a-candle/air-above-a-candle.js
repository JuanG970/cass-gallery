/* The Air Above a Candle — schlieren bench, plain Canvas 2D, no library.
   Two passes per frame: build the temperature field at half resolution, then
   map its gradient through a knife edge to a brightness. The candle, wick and
   flame are baked once at full resolution. */
(function () {
  var cv = document.getElementById('sch');
  if (!cv) throw new Error('canvas #sch not found');
  var ctx = cv.getContext('2d');
  var W = 960, H = 540;
  var CW = 480, CH = 270, SC = 2;          // field resolution and canvas scale
  var still = /[?&]still=1/.test(location.search);

  // ---- scene geometry, in 960x540 pixels -------------------------------
  var FX = 404, TIP = 350, CTOP = 436, TY = 498, BX = 22;
  var DECAY = 270, WID = 2.55, SOFTW = 1.95, FIL = 0.55, TOPFADE = 150;
  var SW2 = SOFTW * SOFTW;
  function ss(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

  // ---- lookup tables ---------------------------------------------------
  var SL = 4096, sinLUT = new Float32Array(SL + 1), EXP_N = 1024, expLUT = new Float32Array(EXP_N + 1);
  for (var i = 0; i <= SL; i++) sinLUT[i] = Math.sin(i / SL * 6.283185307179586);
  for (var i = 0; i <= SL; i++) sinLUT[i] = Math.sin(i * 6.283185307179586 / SL);
  for (var i = 0; i <= EXP_N; i++) expLUT[i] = Math.exp(-i / EXP_N * 9.0);
  var GAMMA = new Uint8Array(1024);
  for (var i = 0; i < 1024; i++) {
    var v = i / 1023;
    GAMMA[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  }
  function s2l(c) { c = c < 0 ? 0 : c > 1 ? 1 : c; return GAMMA[(c * 1023) | 0]; }
  var TAU = 6.283185307179586;

  // ---- static per-row arrays -------------------------------------------
  function meander(h) {
    return 13.0 * Math.sin(h * 0.0071) + 7.0 * Math.sin(h * 0.0197 + 1.5) + 3.0 * Math.sin(h * 0.0463 + 0.4);
  }
  var cxRow = new Float32Array(CH), invW = new Float32Array(CH),
      decCore = new Float32Array(CH), decBlob = new Float32Array(CH),
      fadeRow = new Float32Array(CH), burstRow = new Float32Array(CH),
      ph1Row = new Float32Array(CH), ph2Row = new Float32Array(CH), ph3Row = new Float32Array(CH);
  for (var y = 0; y < CH; y++) {
    var sy = y * SC, h = TIP - sy; if (h < 0) h = 0;
    var w = 11.0 + WID * Math.pow(h, 0.62);
    cxRow[y] = FX + meander(h);
    invW[y] = 1.0 / w;
    var dv = Math.exp(-h / DECAY);
    decCore[y] = dv * ss((TIP - sy) / 34);
    decBlob[y] = dv * ss((TIP - sy) / 220);
    fadeRow[y] = ss(sy / 200);
    burstRow[y] = 0.42 + 0.58 * Math.abs(Math.sin(sy * 0.0173 + 0.7) * Math.sin(sy * 0.0291 - 1.1));
    ph1Row[y] = 0.9 * Math.sin(sy * 0.0117) + 0.6 * Math.sin(sy * 0.0291 + 2.0);
    ph2Row[y] = 0.8 * Math.sin(sy * 0.0093 + 1.1) + 0.5 * Math.sin(sy * 0.0347 + 0.3);
    ph3Row[y] = 0.7 * Math.sin(sy * 0.0151 + 2.6) + 0.5 * Math.sin(sy * 0.0413 + 1.9);
  }
  // bench falloff
  var fal = new Float32Array(CW * CH);
  for (var y = 0; y < CH; y++) {
    var sy = y * SC;
    for (var x = 0; x < CW; x++) {
      var sx = x * SC;
      var e = Math.exp(-Math.pow((sx - 460) / 830, 2) - Math.pow((sy - 245) / 660, 2));
      fal[y * CW + x] = 0.50 + 0.68 * e;
    }
  }

  // ---- turbulence texture: 8 blobs, seamless in the vertical -----------
  var TH = 540;                              // texture rows (field space)
  var blobV = new Float32Array(CW * TH);
  (function bakeBlobs() {
    var rs = 12345;
    function rnd() { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; }
    var n = 9, blobs = [];
    for (var i = 0; i < n; i++) {
      var ph = (i + 0.5) / n;
      blobs.push({
        hb: ph * TH,
        xo: (i % 2 === 0 ? 1 : -1) * (4 + 15 * ph) + (rnd() - 0.5) * 7,
        rb: 4.5 + 15 * ph,
        tb: 0.62 * (0.55 + 0.9 * rnd())
      });
    }
    for (var ty = 0; ty < TH; ty++) {
      for (var tx = 0; tx < CW; tx++) {
        var ax = tx - CW * 0.5, v = 0;
        for (var b = 0; b < n; b++) {
          var dy = ty - blobs[b].hb;
          dy -= TH * Math.round(dy / TH);
          var dx = ax - blobs[b].xo;
          var q = (dx * dx + dy * dy * 1.17) / (blobs[b].rb * blobs[b].rb);
          if (q < 9) v += blobs[b].tb * expLUT[(q / 9 * EXP_N) | 0];
        }
        blobV[ty * CW + tx] = v;
      }
    }
  })();

  // ---- the field ------------------------------------------------------
  var Tbuf = new Float32Array(CW * CH);
  var field = document.createElement('canvas'); field.width = CW; field.height = CH;
  var fctx = field.getContext('2d');
  var fimg = fctx.createImageData(CW, CH);
  var K1 = 0.0590 * SC, K2 = 0.1010 * SC, K3 = 0.1710 * SC;

  function buildField(scroll) {
    var o = 0;
    for (var y = 0; y < CH; y++) {
      var cxv = cxRow[y], iw = invW[y], dc = decCore[y], db = decBlob[y], fd = fadeRow[y],
          bu = burstRow[y], p1 = ph1Row[y], p2 = ph2Row[y], p3 = ph3Row[y];
      var texRow = y + scroll;
      var t0 = Math.floor(texRow), ft = texRow - t0;
      var ta = (t0 % TH + TH) % TH, tb2 = (ta + 1) % TH;
      for (var x = 0; x < CW; x++) {
        var u = (x * SC - cxv) * iw;
        var uu = u * u;
        var core = expLUT[uu > 9 ? EXP_N : (uu / 9 * EXP_N) | 0] * dc;
        // blob texture, sampled in axis-local coordinates and scrolled
        var tx = x - (cxv * 0.5 - CW * 0.5);       // axis-local texel
        tx = tx < 0 ? 0 : tx > CW - 1.001 ? CW - 1.001 : tx;
        var ix = tx | 0, fx2 = tx - ix;
        var r0 = ta * CW, r1 = tb2 * CW;
        var bv = (blobV[r0 + ix] * (1 - fx2) + blobV[r0 + ix + 1] * fx2) * (1 - ft) +
                 (blobV[r1 + ix] * (1 - fx2) + blobV[r1 + ix + 1] * fx2) * ft;
        var tot = core + db * bv;
        // filaments
        var ue = uu * SW2;
        var envv = expLUT[ue > 9 ? EXP_N : (ue / 9 * EXP_N) | 0];
        var F = sinLUT[((x * K1 + p1) * (SL / TAU)) & (SL - 1)] * 0.66 +
                sinLUT[((x * K2 + p2) * (SL / TAU)) & (SL - 1)] * 0.42 +
                sinLUT[((x * K3 + p3) * (SL / TAU)) & (SL - 1)] * 0.24;
        Tbuf[o++] = tot * (1 + FIL * F * envv * bu) * fd;
      }
    }
  }

  var knife = 0.32, KC = Math.cos(knife), KS = Math.sin(knife);
  var nrmInv = 1 / 0.02;
  function drawField() {
    var p = fimg.data, o = 0;
    var base = 0.345, K = 0.82;
    for (var y = 0; y < CH; y++) {
      var row = y * CW, up = row - CW, dn = row + CW;
      if (up < 0) up = row; if (dn >= CW * CH) dn = row;
      for (var x = 0; x < CW; x++) {
        var i = row + x;
        var l = x > 0 ? i - 1 : i, r = x < CW - 1 ? i + 1 : i;
        var gx = (Tbuf[r] - Tbuf[l]) * 0.5, gy = (Tbuf[dn + x] - Tbuf[up + x]) * 0.5;
        var D = (KC * gx + KS * gy) * nrmInv;
        var I = base * (1 + K * D) * fal[i];
        if (I < 0) I = 0; else if (I > 1) I = 1;
        p[o] = GAMMA[(I * 1023) | 0];
        p[o + 1] = GAMMA[(I * 0.99 * 1023) | 0];
        p[o + 2] = GAMMA[(I * 0.96 * 1023) | 0];
        p[o + 3] = 255;
        o += 4;
      }
    }
    fctx.putImageData(fimg, 0, 0);
  }

  // ---- baked art: candle and flame at full resolution ------------------
  function bakeArt(which) {
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var g = c.getContext('2d');
    var im = g.createImageData(W, H), d = im.data, o = 0;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var r = 0, gg = 0, b = 0, a = 0;
        if (which === 'candle') {
          if (y >= TY) { r = 0.010; gg = 0.009; b = 0.010; a = 1; }
          var inBody = x > FX - BX && x < FX + BX && y > CTOP && y < TY;
          if (inBody) {
            var upL = 1 - (y - CTOP) / 78; upL = upL < 0 ? 0 : upL > 1 ? 1 : upL; upL = Math.pow(upL, 1.6);
            var sd = (x - FX) / (BX * 0.95);
            var wax = upL * (0.45 + 0.55 * Math.exp(-sd * sd));
            r = 0.028 + 0.58 * wax; gg = 0.024 + 0.45 * wax; b = 0.022 + 0.31 * wax; a = 1;
          }
          if (Math.abs(x - FX) < BX - 0.8) {
            var q = (x - FX) / BX, lipy = CTOP - 1.8 * (1 - q * q);
            if (Math.abs(y - lipy) < 1.8) { r = 0.95; gg = 0.78; b = 0.52; a = 1; }
          }
          if (Math.abs(x - FX) < 1.5 && y < CTOP && y > CTOP - 13) { r = 0.045; gg = 0.035; b = 0.035; a = 1; }
        } else {
          var t = (CTOP + 2 - y) / (CTOP + 2 - TIP); t = t < 0 ? 0 : t > 1 ? 1 : t;
          var s = Math.sin(t * Math.PI * 0.88 + 0.22); s = s < 0 ? 0 : s;
          var fw = 12.5 * Math.pow(s, 0.5) * (1 - 0.55 * t) + 0.9;
          var fcx = FX + 3.2 * t * t;
          var dx = (x - fcx) / Math.max(fw, 0.05), dy = (y - (CTOP - 42)) / 46;
          var fdd = Math.sqrt(dx * dx + dy * dy);
          var fl = Math.max(0, 1 - fdd); fl = Math.pow(fl, 1.2);
          var co = Math.max(0, 1 - fdd * 1.7); co = Math.pow(co, 1.15);
          var ha = Math.exp(-Math.pow((x - FX) / 48, 2) - Math.pow((y - CTOP + 36) / 62, 2));
          r = fl * 1.00 * 1.9 + co * 1.00 * 1.1 + ha * 0.18;
          gg = fl * 0.68 * 1.9 + co * 0.96 * 1.1 + ha * 0.10;
          b = fl * 0.28 * 1.9 + co * 0.84 * 1.1 + ha * 0.035;
          a = Math.min(1, fl * 2.4 + co * 2.0 + ha * 1.1);
        }
        if (a > 0) {
          var al = Math.min(1, a);
          d[o] = s2l(r); d[o + 1] = s2l(gg); d[o + 2] = s2l(b);
          d[o + 3] = Math.round(al * 255);
        }
        o += 4;
      }
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  var candleArt = bakeArt('candle'), flameArt = bakeArt('flame');

  // ---- normalisation: the 96th percentile of |D| on the first frame ----
  (function calibrate() {
    buildField(0);
    var vals = [], step = 3;
    for (var y = 1; y < CH - 1; y++) {
      for (var x = 1; x < CW - 1; x += step) {
        var i = y * CW + x;
        var gx = (Tbuf[i + 1] - Tbuf[i - 1]) * 0.5, gy = (Tbuf[i + CW] - Tbuf[i - CW]) * 0.5;
        vals.push(Math.abs(KC * gx + KS * gy));
      }
    }
    vals.sort(function (a, b) { return a - b; });
    var p = vals[Math.floor(vals.length * 0.96)] || 0.02;
    nrmInv = 1 / p;
  })();

  // ---- frame ----------------------------------------------------------
  var scroll = 0, t0 = 0, frames = 0, acc = 0;
  var sArg = /[?&]scroll=([0-9.]+)/.exec(location.search);
  if (sArg) scroll = +sArg[1];
  function frame(tMs, scrollPos) {
    buildField(scrollPos);
    drawField();
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(field, 0, 0, CW, CH, 0, 0, W, H);
    ctx.drawImage(candleArt, 0, 0);
    var fl = 1 + 0.035 * Math.sin(tMs * 0.0021) + 0.018 * Math.sin(tMs * 0.0057 + 2);
    var dxf = 1.6 * Math.sin(tMs * 0.0013 + 0.6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(FX, CTOP + 2); ctx.scale(1 / fl, fl); ctx.translate(-FX, -(CTOP + 2));
    ctx.drawImage(flameArt, dxf, 0);
    ctx.restore();
  }

  cv.addEventListener('pointerdown', function (e) { drag = true; setKnife(e); });
  cv.addEventListener('pointermove', function (e) { if (drag) setKnife(e); });
  window.addEventListener('pointerup', function () { drag = false; });
  var drag = false;
  function setKnife(e) {
    var r = cv.getBoundingClientRect();
    knife = -1.2 + 2.4 * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    KC = Math.cos(knife); KS = Math.sin(knife);
  }

  if (still) { frame(0, scroll % TH); cv.dataset.fps = 'still'; return; }

  function loop(now) {
    if (!t0) { t0 = now; }
    var dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    scroll += dt * 26;                       // field px per second
    frame(now, scroll % TH);
    frames++; acc += dt;
    if (acc >= 1) { cv.dataset.fps = (frames / acc).toFixed(1); frames = 0; acc = 0; }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
