/* THEBot Autobau: baut aus ein paar Zahlen ein glattes 3D-Auto (Three.js).
   Die Karosserie ist ein mathematisches Formfeld (Abstand zur Oberfläche), aus dem ein Netz gezogen wird:
   so entstehen runde Flächen, echte Radkästen, Lufteinlässe und weiche Übergänge wie bei einem echten Auto.
   Fenster, Lichter, Türfugen und dunkle Teile sind Masken, die der Shader scharf zeichnet.
   Jedes Modell bekommt aus Klasse, Marke und Name eine eigene Karosserie (Entwürfe weiter unten), frei erfunden im GTA-Stil, keine Nachbauten echter Modelle. */
(function () {
  "use strict";
  if (window.AutoBau) return;
  var T = null;
  var abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max, PI = Math.PI;

  /* ---------- Mathe ---------- */
  function smin(a, b, k) { var h = k - (a > b ? a - b : b - a); if (h <= 0) return a < b ? a : b; h /= k; return (a < b ? a : b) - h * h * k * 0.25; }
  function smax(a, b, k) { var h = k - (a > b ? a - b : b - a); if (h <= 0) return a > b ? a : b; h /= k; return (a > b ? a : b) + h * h * k * 0.25; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  // glatte Kurve durch Punkte (x aufsteigend), als Tabelle für schnelles Nachschlagen
  function lut(pts, x0, x1) {
    var n = pts.length, xs = [], ys = [], i, N = 960;
    for (i = 0; i < n; i++) { xs.push(pts[i][0]); ys.push(pts[i][1]); }
    var h = [], d = [], m = new Array(n);
    for (i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) { if (d[i - 1] * d[i] <= 0) m[i] = 0; else { var w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); } }
    var tab = new Float32Array(N + 1), seg = 0;
    for (var k = 0; k <= N; k++) {
      var x = x0 + (x1 - x0) * k / N;
      while (seg < n - 2 && x > xs[seg + 1]) seg++;
      var hh = h[seg], t = clamp((x - xs[seg]) / hh, 0, 1), t2 = t * t, t3 = t2 * t;
      tab[k] = (2 * t3 - 3 * t2 + 1) * ys[seg] + (t3 - 2 * t2 + t) * hh * m[seg] + (-2 * t3 + 3 * t2) * ys[seg + 1] + (t3 - t2) * hh * m[seg + 1];
    }
    var inv = N / (x1 - x0);
    // Catmull-Rom zwischen den Tabellenwerten: die Steigung bleibt stetig, sonst flackern die Normalen (Zacken auf den Flächen)
    return function (x) {
      var f = (x - x0) * inv; if (f <= 0) return tab[0]; if (f >= N) return tab[N];
      var i2 = f | 0, t4 = f - i2, p0 = tab[i2 > 0 ? i2 - 1 : 0], p1 = tab[i2], p2 = tab[i2 + 1], p3 = tab[i2 + 2 <= N ? i2 + 2 : N];
      return p1 + 0.5 * t4 * (p2 - p0 + t4 * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t4 * (3 * (p1 - p2) + p3 - p0)));
    };
  }
  function ell(px, py, pz, rx, ry, rz) { // Ellipsoid, Abstand angenähert
    var a = px / rx, b = py / ry, c = pz / rz, k0 = sqrt(a * a + b * b + c * c);
    var a1 = px / (rx * rx), b1 = py / (ry * ry), c1 = pz / (rz * rz), k1 = sqrt(a1 * a1 + b1 * b1 + c1 * c1);
    return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -min(rx, ry, rz);
  }
  function box3(px, py, pz, hx, hy, hz, r) { // abgerundete Box, Abstand (außen positiv)
    var qx = (px < 0 ? -px : px) - (hx - r), qy = (py < 0 ? -py : py) - (hy - r), qz = (pz < 0 ? -pz : pz) - (hz - r);
    var ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, oz = qz > 0 ? qz : 0, m = qx > qy ? (qx > qz ? qx : qz) : (qy > qz ? qy : qz);
    return sqrt(ox * ox + oy * oy + oz * oz) + (m < 0 ? m : 0) - r;
  }
  function rr(px, py, hx, hy, r) { // abgerundetes Rechteck, innen positiv
    var qx = (px < 0 ? -px : px) - (hx - r), qy = (py < 0 ? -py : py) - (hy - r);
    var ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, m = qx > qy ? qx : qy;
    return -(sqrt(ox * ox + oy * oy) + (m < 0 ? m : 0) - r);
  }

  /* ---------- Karosserie-Typen ----------
     x = Länge (vorne +), y = Höhe, z = Breite, alles in Metern. top/bot/plan sind Kurven entlang der Länge. */
  function typ(o) {
    var P = { rTop: 0.22, rBot: 0.1, crown: 0.1, tumble: 0.05, capR: 0.22, kBlend: 0.1, gap: 0.06, inset: 0.035, skirt: 0.16, kArch: 0.09, wideD: 0.07, aspekt: 0.5 };
    for (var k in o) P[k] = o[k];
    P.cab = P.cab || null;
    if (!P.fix) { // schärfere Kanten: weniger weiche Rundungen als im ersten Entwurf
      P.rTop *= 0.74; P.capR *= 0.78; P.kBlend *= 0.8;
      if (P.cab) { P.cab = cab(P.cab); P.cab.k *= 0.62; }
    }
    if (P.ridge === undefined) P.ridge = 0.016;
    return P;
  }
  var CAB = { k: 0.11, crown: 0.12, wrap: 0.18, wrapR: 0.1, wA: 0.075, wC: 0.085, wRoof: 0.055, wBase: 0.03 };
  function cab(o) { var c = {}, k; for (k in CAB) c[k] = CAB[k]; for (k in o) c[k] = o[k]; return c; }

  var TYPEN = {
    proto: typ({ aspekt: 0.3, gap: 0.05,
      rTop: 0.1, rBot: 0.06, capR: 0.1, kBlend: 0.07, crown: 0.06, tumble: 0.05, kArch: 0.13, fix: true, ridge: 0.012,
      L: 4.75, W: 2.0, H: 1.16, R: 0.355, Rr: 0.37, tw: 0.3, twr: 0.36, xf: 1.42, xr: -1.38, skirt: 0.14,
      top: [[-2.375, 0.72], [-2.25, 0.82], [-1.9, 0.88], [-1.3, 0.88], [-0.7, 0.82], [-0.1, 0.74], [0.5, 0.72], [1.0, 0.73], [1.6, 0.68], [2.0, 0.52], [2.375, 0.32]],
      bot: [[-2.375, 0.3], [-2.1, 0.2], [-1.6, 0.13], [1.7, 0.13], [2.1, 0.12], [2.375, 0.14]],
      plan: [[-2.375, 0.72], [-2.1, 0.88], [-1.38, 0.99], [-0.5, 0.9], [0.4, 0.87], [1.42, 0.985], [1.95, 0.9], [2.375, 0.7]],
      cab: cab({ k: 0.07, wBase: 0.04, wx0: 0.62, wy0: 0.72, wx1: -0.02, wy1: 1.0, rx1: -0.8, ry1: 0.97, rx0: -1.35, ry0: 0.86, by: 0.73, hwB: 0.64, hwR: 0.46, roof: 1.0, wrap: 0.3 }),
      fenders: [[1.4, 0.5, 0.66, 0.27, 0.28, 0.3], [-1.38, 0.58, 0.7, 0.35, 0.35, 0.33]],
      intakes: [{ t: "s", cx: -0.72, cy: 0.46, hx: 0.3, hy: 0.15, hz: 0.12, r: 0.06, sh: 0.7 }, { t: "f", cy: 0.28, hx: 0.5, hy: 0.09, hz: 0.14, r: 0.04 },
        ],
      vent: { cx: 1.05, cz: 0.5, hx: 0.42, hz: 0.07, rot: -0.55, r: 0.03 },
      scoop: { cx: -0.3, cy: 1.04, hx: 0.3, hy: 0.1, hz: 0.14, r: 0.07 },
      fin: { x0: -0.5, x1: -2.15, y0: 0.99, y1: 1.04, th: 0.016, yb: 0.6 },
      door: { x0: -0.4, x1: 0.55, y0: 0.24, y1: 0.78, r: 0.07 }, hood: { x0: 0.8, x1: 2.2, hz: 0.7, r: 0.08 },
      lampF: { cz: 0.62, cy: 0.5, hx: 0.19, hy: 0.011, rot: 1.05, r: 0.008, x: true }, lampR: { cz: 0.62, cy: 0.74, hx: 0.34, hy: 0.04, rot: 0.05, r: 0.03 },
      mirror: { x: 0.9, y: 0.68, z: 0.95 }, wingX: -2.08, grill: { cy: 0.3, hx: 0.5, hy: 0.1 }, stockWing: true, nogrille: true, nogriff: true, horse: { cy: 0.235, w: 0.15, h: 0.12 },
      serie: { n: 10, form: "d", m: 0x16171b, met: 0.8, rau: 0.3, lip: 0x1b1c20, hw: 0.03, twin: 0.1, center: true }
    }),
    hyper: typ({ aspekt: 0.32, gap: 0.055,
      rTop: 0.19, capR: 0.17, kBlend: 0.09, crown: 0.09,
      L: 4.6, W: 2.04, H: 1.2, R: 0.345, Rr: 0.355, tw: 0.285, twr: 0.335, xf: 1.4, xr: -1.34,
      top: [[-2.3, 0.88], [-2.15, 0.96], [-1.8, 1.0], [-1.2, 1.0], [-0.6, 0.95], [0, 0.9], [0.6, 0.84], [1.1, 0.77], [1.7, 0.66], [2.05, 0.55], [2.3, 0.44]],
      bot: [[-2.3, 0.34], [-2.05, 0.22], [-1.6, 0.15], [1.7, 0.15], [2.05, 0.18], [2.3, 0.22]],
      plan: [[-2.3, 0.74], [-2.0, 0.9], [-1.34, 0.99], [-0.5, 0.93], [0.4, 0.91], [1.4, 0.98], [1.9, 0.9], [2.3, 0.64]],
      cab: cab({ k: 0.1, wBase: 0.05, wx0: 0.64, wy0: 0.84, wx1: 0.02, wy1: 1.2, rx1: -0.78, ry1: 1.19, rx0: -1.5, ry0: 0.98, by: 0.88, hwB: 0.82, hwR: 0.62, roof: 1.2 }),
      fenders: [[1.4, 0.53, 0.5, 0.33, 0.3, 0.3], [-1.34, 0.6, 0.64, 0.44, 0.37, 0.34]],
      intakes: [{ t: "s", cx: -0.74, cy: 0.54, hx: 0.27, hy: 0.16, hz: 0.14, r: 0.05 }, { t: "f", cy: 0.31, hx: 0.46, hy: 0.09, hz: 0.14, r: 0.04 }],
      door: { x0: -0.5, x1: 0.52, y0: 0.26, y1: 0.84, r: 0.07 }, hood: { x0: 0.72, x1: 2.05, hz: 0.72, r: 0.08 },
      lampF: { cz: 0.66, cy: 0.52, hx: 0.27, hy: 0.04, rot: -0.3, r: 0.03 }, lampR: { cz: 0.6, cy: 0.8, hx: 0.36, hy: 0.045, rot: 0.1, r: 0.03 },
      mirror: { x: 0.58, y: 0.94, z: 0.95 }, wingX: -2.0, grill: { cy: 0.32, hx: 0.46, hy: 0.1 }
    }),
    sport: typ({ aspekt: 0.37, gap: 0.06,
      rTop: 0.17, capR: 0.15, kBlend: 0.08, crown: 0.08,
      L: 4.6, W: 1.88, H: 1.3, R: 0.335, Rr: 0.345, tw: 0.255, twr: 0.29, xf: 1.4, xr: -1.3,
      top: [[-2.3, 0.92], [-2.15, 0.98], [-1.8, 1.0], [-1.3, 0.99], [-0.8, 0.97], [0, 0.95], [0.5, 0.92], [1.0, 0.88], [1.6, 0.8], [2.0, 0.66], [2.3, 0.52]],
      bot: [[-2.3, 0.38], [-2.0, 0.24], [-1.5, 0.16], [1.6, 0.16], [2.0, 0.2], [2.3, 0.24]],
      plan: [[-2.3, 0.74], [-2.0, 0.9], [-1.3, 0.99], [-0.5, 0.95], [0.4, 0.94], [1.4, 0.99], [1.9, 0.92], [2.3, 0.7]],
      cab: cab({ k: 0.09, wBase: 0.05, wx0: 0.35, wy0: 0.94, wx1: -0.35, wy1: 1.3, rx1: -1.0, ry1: 1.27, rx0: -1.8, ry0: 1.0, by: 0.96, hwB: 0.8, hwR: 0.58, roof: 1.3 }),
      fenders: [[1.4, 0.55, 0.52, 0.33, 0.3, 0.28], [-1.3, 0.6, 0.6, 0.42, 0.36, 0.3]],
      intakes: [{ t: "f", cy: 0.31, hx: 0.4, hy: 0.09, hz: 0.14, r: 0.04 }],
      door: { x0: -0.5, x1: 0.4, y0: 0.26, y1: 0.95, r: 0.07 }, hood: { x0: 0.5, x1: 2.0, hz: 0.7, r: 0.08 },
      lampF: { cz: 0.62, cy: 0.62, hx: 0.24, hy: 0.06, rot: -0.2, r: 0.04 }, lampR: { cz: 0.58, cy: 0.8, hx: 0.3, hy: 0.05, rot: 0.1, r: 0.03 },
      mirror: { x: 0.34, y: 1.0, z: 0.9 }, wingX: -2.0, grill: { cy: 0.33, hx: 0.42, hy: 0.09 }
    }),
    kompakt: typ({ aspekt: 0.55, gap: 0.07,
      rTop: 0.2, capR: 0.16, kBlend: 0.09, crown: 0.09, skirt: 0.2,
      L: 4.1, W: 1.8, H: 1.46, R: 0.31, Rr: 0.31, tw: 0.215, twr: 0.215, xf: 1.3, xr: -1.3,
      top: [[-2.05, 1.02], [-1.9, 1.05], [-1.5, 1.05], [-1.0, 1.03], [0, 1.0], [0.5, 0.97], [1.0, 0.92], [1.5, 0.86], [1.85, 0.75], [2.05, 0.62]],
      bot: [[-2.05, 0.4], [-1.8, 0.28], [-1.4, 0.19], [1.4, 0.19], [1.8, 0.24], [2.05, 0.28]],
      plan: [[-2.05, 0.9], [-1.8, 0.97], [-1.3, 0.99], [-0.5, 0.96], [0.4, 0.96], [1.3, 0.99], [1.75, 0.97], [2.05, 0.9]],
      cab: cab({ k: 0.1, wBase: 0.05, wx0: 0.62, wy0: 0.98, wx1: -0.05, wy1: 1.46, rx1: -1.25, ry1: 1.44, rx0: -1.9, ry0: 1.08, by: 1.0, hwB: 0.76, hwR: 0.62, roof: 1.46, bx: -0.25, bw: 0.045 }),
      fenders: [[1.3, 0.52, 0.45, 0.28, 0.26, 0.24], [-1.3, 0.56, 0.45, 0.3, 0.26, 0.24]],
      intakes: [{ t: "f", cy: 0.34, hx: 0.36, hy: 0.07, hz: 0.12, r: 0.03 }],
      door: { x0: -0.2, x1: 0.62, y0: 0.3, y1: 1.0, r: 0.06 }, door2: { x0: -1.1, x1: -0.3, y0: 0.3, y1: 1.0, r: 0.06 }, hood: { x0: 0.7, x1: 1.9, hz: 0.66, r: 0.07 },
      lampF: { cz: 0.62, cy: 0.74, hx: 0.22, hy: 0.075, rot: -0.12, r: 0.05 }, lampR: { cz: 0.66, cy: 0.9, hx: 0.12, hy: 0.14, rot: 0.0, r: 0.04 },
      mirror: { x: 0.56, y: 1.04, z: 0.86 }, wingX: -1.9, grill: { cy: 0.46, hx: 0.34, hy: 0.09 }
    }),
    klein: typ({ aspekt: 0.56, gap: 0.07,
      rTop: 0.2, capR: 0.15, kBlend: 0.09, crown: 0.09, skirt: 0.2,
      L: 3.65, W: 1.68, H: 1.5, R: 0.28, Rr: 0.28, tw: 0.19, twr: 0.19, xf: 1.15, xr: -1.2,
      top: [[-1.825, 1.0], [-1.7, 1.03], [-1.3, 1.04], [0, 1.0], [0.45, 0.96], [0.9, 0.9], [1.4, 0.82], [1.7, 0.72], [1.825, 0.62]],
      bot: [[-1.825, 0.38], [-1.6, 0.27], [-1.2, 0.19], [1.2, 0.19], [1.6, 0.24], [1.825, 0.28]],
      plan: [[-1.825, 0.9], [-1.6, 0.97], [-1.2, 0.99], [0, 0.97], [1.15, 0.99], [1.5, 0.97], [1.825, 0.9]],
      cab: cab({ k: 0.1, wBase: 0.05, wx0: 0.48, wy0: 0.97, wx1: -0.02, wy1: 1.5, rx1: -1.0, ry1: 1.5, rx0: -1.65, ry0: 1.1, by: 1.0, hwB: 0.7, hwR: 0.6, roof: 1.5 }),
      fenders: [[1.15, 0.5, 0.4, 0.26, 0.24, 0.22], [-1.2, 0.54, 0.4, 0.28, 0.24, 0.22]],
      intakes: [{ t: "f", cy: 0.33, hx: 0.3, hy: 0.06, hz: 0.1, r: 0.03 }],
      door: { x0: -0.6, x1: 0.46, y0: 0.3, y1: 1.0, r: 0.06 }, hood: { x0: 0.55, x1: 1.7, hz: 0.6, r: 0.07 },
      lampF: { cz: 0.54, cy: 0.7, hx: 0.17, hy: 0.09, rot: 0.0, r: 0.07 }, lampR: { cz: 0.56, cy: 0.86, hx: 0.1, hy: 0.14, rot: 0.0, r: 0.04 },
      mirror: { x: 0.44, y: 1.04, z: 0.8 }, wingX: -1.7, grill: { cy: 0.45, hx: 0.28, hy: 0.08 }
    }),
    sedan: typ({ aspekt: 0.5, gap: 0.075,
      rTop: 0.21, capR: 0.18, kBlend: 0.1, crown: 0.09, skirt: 0.2,
      L: 4.8, W: 1.86, H: 1.46, R: 0.33, Rr: 0.33, tw: 0.235, twr: 0.235, xf: 1.45, xr: -1.4,
      top: [[-2.4, 1.0], [-2.25, 1.04], [-1.9, 1.05], [-1.5, 1.03], [0, 1.02], [0.5, 1.0], [0.9, 0.97], [1.5, 0.92], [2.0, 0.82], [2.4, 0.66]],
      bot: [[-2.4, 0.4], [-2.0, 0.27], [-1.5, 0.19], [1.5, 0.19], [2.0, 0.24], [2.4, 0.3]],
      plan: [[-2.4, 0.9], [-2.0, 0.97], [-1.4, 0.99], [-0.5, 0.98], [0.5, 0.98], [1.45, 0.99], [2.1, 0.97], [2.4, 0.9]],
      cab: cab({ k: 0.11, wBase: 0.05, wx0: 0.75, wy0: 1.0, wx1: 0.1, wy1: 1.46, rx1: -0.75, ry1: 1.45, rx0: -1.3, ry0: 1.06, by: 1.02, hwB: 0.78, hwR: 0.62, roof: 1.46, bx: -0.12, bw: 0.05 }),
      fenders: [[1.45, 0.54, 0.46, 0.28, 0.26, 0.24], [-1.4, 0.58, 0.46, 0.3, 0.26, 0.24]],
      intakes: [{ t: "f", cy: 0.35, hx: 0.4, hy: 0.07, hz: 0.12, r: 0.03 }],
      door: { x0: -0.05, x1: 0.78, y0: 0.3, y1: 1.02, r: 0.06 }, door2: { x0: -0.95, x1: -0.2, y0: 0.3, y1: 1.02, r: 0.06 }, hood: { x0: 0.85, x1: 2.3, hz: 0.7, r: 0.07 },
      lampF: { cz: 0.66, cy: 0.64, hx: 0.28, hy: 0.06, rot: -0.2, r: 0.04 }, lampR: { cz: 0.66, cy: 0.8, hx: 0.22, hy: 0.06, rot: 0.0, r: 0.03 },
      mirror: { x: 0.72, y: 1.06, z: 0.88 }, wingX: -2.1, grill: { cy: 0.5, hx: 0.38, hy: 0.09 }
    }),
    lux: typ({ aspekt: 0.46, gap: 0.075,
      rTop: 0.22, capR: 0.19, kBlend: 0.1, crown: 0.08, skirt: 0.2,
      L: 5.2, W: 1.95, H: 1.5, R: 0.35, Rr: 0.35, tw: 0.245, twr: 0.245, xf: 1.6, xr: -1.5,
      top: [[-2.6, 1.04], [-2.45, 1.08], [-2.0, 1.09], [-1.6, 1.07], [0, 1.06], [0.6, 1.04], [1.0, 1.02], [1.7, 0.97], [2.2, 0.88], [2.6, 0.72]],
      bot: [[-2.6, 0.42], [-2.2, 0.28], [-1.6, 0.2], [1.7, 0.2], [2.2, 0.26], [2.6, 0.32]],
      plan: [[-2.6, 0.9], [-2.2, 0.97], [-1.5, 0.99], [-0.5, 0.98], [0.5, 0.98], [1.6, 0.99], [2.3, 0.97], [2.6, 0.9]],
      cab: cab({ k: 0.12, wBase: 0.05, wx0: 0.9, wy0: 1.04, wx1: 0.2, wy1: 1.5, rx1: -0.85, ry1: 1.49, rx0: -1.5, ry0: 1.1, by: 1.06, hwB: 0.82, hwR: 0.66, roof: 1.5, bx: -0.15, bw: 0.055 }),
      fenders: [[1.6, 0.56, 0.48, 0.3, 0.28, 0.24], [-1.5, 0.6, 0.48, 0.3, 0.28, 0.24]],
      intakes: [{ t: "f", cy: 0.36, hx: 0.44, hy: 0.07, hz: 0.12, r: 0.03 }],
      door: { x0: -0.05, x1: 0.9, y0: 0.32, y1: 1.06, r: 0.06 }, door2: { x0: -1.15, x1: -0.2, y0: 0.32, y1: 1.06, r: 0.06 }, hood: { x0: 1.0, x1: 2.5, hz: 0.74, r: 0.07 },
      lampF: { cz: 0.7, cy: 0.7, hx: 0.3, hy: 0.06, rot: -0.14, r: 0.04 }, lampR: { cz: 0.72, cy: 0.86, hx: 0.26, hy: 0.06, rot: 0.0, r: 0.03 },
      mirror: { x: 0.88, y: 1.1, z: 0.93 }, wingX: -2.3, grill: { cy: 0.52, hx: 0.42, hy: 0.1 }
    }),
    suv: typ({ aspekt: 0.6, rails: true,
      rTop: 0.2, capR: 0.16, kBlend: 0.1, crown: 0.06, skirt: 0.52, gap: 0.09,
      L: 4.85, W: 1.96, H: 1.78, R: 0.42, Rr: 0.42, tw: 0.27, twr: 0.27, xf: 1.48, xr: -1.42,
      top: [[-2.42, 1.3], [-2.3, 1.34], [-1.9, 1.36], [-1.3, 1.34], [0, 1.32], [0.5, 1.3], [1.0, 1.26], [1.6, 1.2], [2.1, 1.1], [2.42, 0.95]],
      bot: [[-2.42, 0.5], [-2.0, 0.4], [-1.5, 0.3], [1.5, 0.3], [2.0, 0.36], [2.42, 0.42]],
      plan: [[-2.42, 0.92], [-2.0, 0.97], [-1.42, 0.99], [-0.5, 0.98], [0.5, 0.98], [1.48, 0.99], [2.1, 0.97], [2.42, 0.92]],
      cab: cab({ k: 0.1, wBase: 0.05, wx0: 0.95, wy0: 1.28, wx1: 0.5, wy1: 1.78, rx1: -1.35, ry1: 1.78, rx0: -1.65, ry0: 1.35, by: 1.3, hwB: 0.88, hwR: 0.74, roof: 1.78, bx: -0.3, bw: 0.05 }),
      fenders: [[1.48, 0.68, 0.5, 0.36, 0.28, 0.24], [-1.42, 0.72, 0.5, 0.36, 0.28, 0.24]],
      intakes: [{ t: "f", cy: 0.52, hx: 0.46, hy: 0.09, hz: 0.12, r: 0.03 }],
      door: { x0: -0.2, x1: 0.88, y0: 0.5, y1: 1.3, r: 0.06 }, door2: { x0: -1.25, x1: -0.3, y0: 0.5, y1: 1.3, r: 0.06 }, hood: { x0: 1.1, x1: 2.25, hz: 0.78, r: 0.07 },
      lampF: { cz: 0.7, cy: 0.95, hx: 0.22, hy: 0.09, rot: -0.1, r: 0.05 }, lampR: { cz: 0.74, cy: 1.2, hx: 0.1, hy: 0.2, rot: 0.0, r: 0.04 },
      mirror: { x: 0.95, y: 1.36, z: 1.0 }, wingX: -2.3, grill: { cy: 0.74, hx: 0.5, hy: 0.16 }
    }),
    super: typ({ aspekt: 0.33, gap: 0.055,
      rTop: 0.16, capR: 0.14, kBlend: 0.07, crown: 0.08,
      L: 4.52, W: 1.96, H: 1.16, R: 0.335, Rr: 0.345, tw: 0.27, twr: 0.32, xf: 1.34, xr: -1.28,
      top: [[-2.26, 0.82], [-2.1, 0.92], [-1.75, 0.97], [-1.2, 0.97], [-0.6, 0.92], [0, 0.87], [0.55, 0.81], [1.05, 0.74], [1.6, 0.645], [2.0, 0.535], [2.26, 0.43]],
      bot: [[-2.26, 0.3], [-2.0, 0.2], [-1.5, 0.13], [1.5, 0.13], [1.95, 0.16], [2.26, 0.2]],
      plan: [[-2.26, 0.72], [-2.0, 0.88], [-1.28, 0.985], [-0.5, 0.92], [0.4, 0.9], [1.34, 0.975], [1.85, 0.9], [2.26, 0.62]],
      cab: cab({ k: 0.08, wBase: 0.05, wx0: 0.56, wy0: 0.81, wx1: -0.04, wy1: 1.15, rx1: -0.62, ry1: 1.14, rx0: -1.38, ry0: 0.93, by: 0.84, hwB: 0.8, hwR: 0.6, roof: 1.15 }),
      fenders: [[1.34, 0.52, 0.5, 0.33, 0.3, 0.3], [-1.28, 0.58, 0.62, 0.42, 0.36, 0.34]],
      intakes: [{ t: "s", cx: -0.68, cy: 0.52, hx: 0.25, hy: 0.15, hz: 0.13, r: 0.05 }, { t: "f", cy: 0.3, hx: 0.42, hy: 0.09, hz: 0.14, r: 0.04 }],
      door: { x0: -0.42, x1: 0.46, y0: 0.24, y1: 0.8, r: 0.06 }, hood: { x0: 0.68, x1: 2.0, hz: 0.7, r: 0.08 },
      lampF: { cz: 0.62, cy: 0.5, hx: 0.26, hy: 0.035, rot: -0.28, r: 0.03 }, lampR: { cz: 0.55, cy: 0.74, hx: 0.34, hy: 0.04, rot: 0.1, r: 0.03 },
      mirror: { x: 0.52, y: 0.9, z: 0.93 }, wingX: -1.95, grill: { cy: 0.3, hx: 0.44, hy: 0.1 }
    })
  };

  (function () {
    var q = {}, k, pr = TYPEN.proto;
    for (k in pr) q[k] = pr[k];
    q.H = 1.08; q.scoop = null; q.fin = null; q.stockWing = false; q.aspekt = 0.32;
    q.top = [[-2.375, 0.7], [-2.25, 0.78], [-1.9, 0.83], [-1.3, 0.84], [-0.7, 0.79], [-0.1, 0.72], [0.5, 0.67], [1.0, 0.63], [1.6, 0.55], [2.0, 0.44], [2.375, 0.3]];
    q.cab = cab({ k: 0.05, wBase: 0.04, wx0: 0.78, wy0: 0.64, wx1: 0.02, wy1: 1.04, rx1: -0.85, ry1: 1.02, rx0: -1.5, ry0: 0.86, by: 0.64, hwB: 0.7, hwR: 0.52, roof: 1.04, wrap: 0.3 });
    q.lampF = { cz: 0.64, cy: 0.5, hx: 0.3, hy: 0.04, rot: -0.3, r: 0.03 };
    q.wingX = -2.0; q.nogriff = true; q.nogrille = false; q.horse = null;
    TYPEN.hyper = q; TYPEN.proto.rearDark = 0.4; q.rearDark = 0.4;
    var sv = TYPEN.super, sp = TYPEN.sport; sv.rearDark = 0.36; sp.rearDark = 0.3;
    var fd = { klein: [0.36, 0.34], kompakt: [0.38, 0.36], sedan: [0.4, 0.38], lux: [0.42, 0.4], suv: [0.62, 0.6] };
    for (var kk in fd) { TYPEN[kk].frontDark = fd[kk][0]; TYPEN[kk].rearDark = fd[kk][1]; }
    sv.vent = { cx: 1.0, cz: 0.46, hx: 0.36, hz: 0.06, rot: -0.4, r: 0.025 };
    sp.vent = { cx: 0.95, cz: 0.46, hx: 0.34, hz: 0.06, rot: -0.35, r: 0.025 };
  })();

  /* ---------- Entwürfe: jedes Modell bekommt eine eigene Karosserie ----------
     Grundform (Mittelmotor, Frontmotor, Heckmotor, Schrägheck, Limousine, Kombi, SUV, Geländewagen, Van, Pick-up, offen)
     + Markenstil (Scheinwerfer, Grill, Rückleuchten, Felgen) + Eigenheiten des Modells + etwas Zufall aus dem Namen.
     Alles frei erfunden im GTA-Stil: erinnert an die Vorbilder, ist aber kein Nachbau. */
  function zufall(text) {
    var h = 2166136261 >>> 0, i;
    for (i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return function () { h = (h + 0x6D2B79F5) >>> 0; var t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function normName(s) { return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim(); }

  // Serienfelgen (Tuning-Felgen stehen in STIL)
  var SERIEN = [
    { n: 5, form: "s", m: 0x9aa0aa, met: 0.9, rau: 0.3 },                              // 0 Fünfspeiche silber
    { n: 5, form: "d", hw: 0.075, twin: 0.12, m: 0xb4b9c1, met: 0.95, rau: 0.22 },     // 1 Doppelspeiche silber
    { n: 5, form: "y", m: 0x8d939d, met: 0.9, rau: 0.28 },                             // 2 Y-Speiche
    { n: 10, form: "d", hw: 0.045, m: 0xa9afb8, met: 0.92, rau: 0.25 },                // 3 Zehnspeiche
    { n: 14, form: "d", hw: 0.03, m: 0x3c4048, met: 0.9, rau: 0.3 },                   // 4 Vielspeiche graphit
    { n: 8, form: "b", m: 0x9da3ad, met: 0.85, rau: 0.35 },                            // 5 Turbine
    { n: 6, form: "b", m: 0xb9bec6, met: 0.6, rau: 0.45 },                             // 6 schlicht (Kleinwagen)
    { n: 5, form: "d", hw: 0.06, twin: 0.1, m: 0x1b1d22, met: 0.8, rau: 0.35 },        // 7 schwarz Doppelspeiche
    { n: 10, form: "d", hw: 0.03, twin: 0.1, m: 0x16171b, met: 0.8, rau: 0.3, center: true }, // 8 Zentralverschluss schwarz
    { n: 7, form: "s", m: 0xb8bec6, met: 0.95, rau: 0.18 },                            // 9 Siebenspeiche poliert
    { n: 6, form: "b", m: 0xdfe3ea, met: 1, rau: 0.1 },                                // 10 Chrom breit
    { n: 20, form: "d", hw: 0.022, m: 0xb08d57, met: 0.9, rau: 0.3, center: true },    // 11 Vielspeiche bronze
    { n: 5, form: "s", m: 0x2a2d33, met: 0.85, rau: 0.3 },                             // 12 Fünfspeiche dunkel
    { n: 9, form: "y", m: 0x9ba1aa, met: 0.9, rau: 0.25 },                             // 13 Y schmal
    { n: 12, form: "d", hw: 0.034, twin: 0.08, m: 0x5d636c, met: 0.9, rau: 0.25, center: true } // 14 Vielspeiche titan
  ];

  /* Markenstil. lf/rl: [Form, Breite, Höhe, Neigung, Abstand zur Mitte] (Breite und Abstand relativ zur Bugbreite)
     gr: [Form, Breite, Höhe, Höhenversatz], fe: Serienfelgen, au: Serienauspuff, rund/keil: Grundcharakter */
  var MARKE = {
    "volkswerk": { lf: [10, 0.292, 0.051, -0.05, 0.62], gr: [11, 0.445, 0.062, 0.03], rl: [0, 0.259, 0.068, 0, 0.64], fe: [0, 3, 13], rund: 0.45, keil: 0.35 },
    "orpel": { lf: [9, 0.281, 0.054, -0.1, 0.62], gr: [1, 0.382, 0.056, 0.02], rl: [0, 0.216, 0.068, 0.1, 0.66], fe: [2, 0, 12], rund: 0.5, keil: 0.4 },
    "fiato": { lf: [8, 0.216, 0.068, 0.1, 0.62], gr: [11, 0.297, 0.05, 0], rl: [5, 0.097, 0.135, 0, 0.72], fe: [6, 0, 9], rund: 0.65, keil: 0.3 },
    "minimo": { lf: [2, 0.216, 0.082, 0, 0.6], gr: [3, 0.424, 0.125, 0], rl: [5, 0.13, 0.135, 0, 0.7], fe: [9, 1, 7], rund: 0.55, keil: 0.2, dach: 1 },
    "toyomi": { lf: [9, 0.324, 0.047, -0.18, 0.62], gr: [3, 0.509, 0.125, -0.05], rl: [0, 0.259, 0.061, -0.06, 0.64], fe: [3, 2, 7], rund: 0.45, keil: 0.55 },
    "forden": { lf: [0, 0.292, 0.068, -0.06, 0.62], gr: [3, 0.509, 0.125, 0], rl: [0, 0.216, 0.081, 0, 0.66], fe: [0, 1, 7], rund: 0.4, keil: 0.4 },
    "chevalet": { lf: [1, 0.324, 0.041, -0.12, 0.62], gr: [1, 0.488, 0.112, -0.02], rl: [0, 0.238, 0.068, 0, 0.66], fe: [7, 3, 0], rund: 0.35, keil: 0.55, chromGrill: 1 },
    "nissato": { lf: [9, 0.324, 0.061, -0.2, 0.62], gr: [1, 0.403, 0.1, 0], rl: [0, 0.216, 0.068, 0.15, 0.66], fe: [2, 0, 12], rund: 0.5, keil: 0.45 },
    "bavarum": { lf: [3, 0.324, 0.045, -0.06, 0.6], gr: [2, 0.36, 0.112, 0], rl: [0, 0.259, 0.068, 0.12, 0.64], fe: [2, 13, 4], rund: 0.45, keil: 0.5 },
    "audela": { lf: [9, 0.324, 0.051, -0.14, 0.62], gr: [3, 0.445, 0.175, -0.03], rl: [1, 0.259, 0.054, 0, 0.64], fe: [3, 13, 4], rund: 0.4, keil: 0.55 },
    "mercadi": { lf: [9, 0.313, 0.061, -0.1, 0.62], gr: [1, 0.445, 0.125, 0], rl: [0, 0.259, 0.068, 0.05, 0.64], fe: [1, 13, 3], rund: 0.55, keil: 0.4, chromGrill: 1 },
    "porzano": { lf: [2, 0.194, 0.074, 0, 0.62], gr: [0], rl: [1, 0.281, 0.043, 0, 0.62], fe: [1, 3, 9], rund: 0.65, keil: 0.4, fi: 3 },
    "lambrucci": { lf: [5, 0.367, 0.068, -0.3, 0.6], gr: [0], rl: [4, 0.281, 0.081, -0.2, 0.62], fe: [8, 4, 7], rund: 0.08, keil: 0.92, fi: 2, au: "mitte2", wild: 0.2, ch: "keil" },
    "ferrazzi": { lf: [11, 0.324, 0.068, -0.22, 0.62], gr: [9, 0.445, 0.094, -0.02], rl: [2, 0.259, 0.06, 0, 0.62], fe: [9, 4, 1], rund: 0.65, keil: 0.45, au: "vier" , ch: "tropfen" },
    "mclarin": { lf: [11, 0.302, 0.081, -0.12, 0.62], gr: [8, 0.424, 0.062, -0.06], rl: [8, 0.346, 0.035, 0.1, 0.6], fe: [4, 8, 9], rund: 0.8, keil: 0.55, au: "mitte2", fi: 2 , ch: "tropfen" },
    "aston merton": { lf: [1, 0.324, 0.047, -0.25, 0.62], gr: [9, 0.424, 0.112, 0], rl: [8, 0.324, 0.035, 0.1, 0.62], fe: [9, 1, 4], rund: 0.6, keil: 0.4, chromGrill: 1, au: "vier" },
    "bentlow": { lf: [3, 0.346, 0.06, 0, 0.6], gr: [6, 0.339, 0.15, 0], rl: [9, 0.173, 0.081, 0, 0.66], fe: [10, 1, 9], rund: 0.55, keil: 0.25, au: "zwei" },
    "rolls-reign": { lf: [1, 0.259, 0.054, 0, 0.66], gr: [6, 0.212, 0.225, 0], rl: [5, 0.13, 0.135, 0, 0.68], fe: [10, 9], rund: 0.35, keil: 0.1, au: "kein" },
    "reneau": { lf: [9, 0.281, 0.061, -0.1, 0.62], gr: [3, 0.382, 0.1, 0], rl: [0, 0.216, 0.081, 0.1, 0.66], fe: [0, 2, 6], rund: 0.55, keil: 0.4 },
    "peugette": { lf: [9, 0.292, 0.047, -0.16, 0.62], gr: [8, 0.445, 0.1, -0.02], rl: [7, 0.216, 0.068, 0, 0.64], fe: [2, 0, 7], rund: 0.45, keil: 0.5 },
    "skodar": { lf: [9, 0.292, 0.054, -0.1, 0.62], gr: [6, 0.382, 0.1, 0], rl: [3, 0.216, 0.06, 0, 0.66], fe: [0, 3, 13], rund: 0.45, keil: 0.4, chromGrill: 1 },
    "siesto": { lf: [9, 0.292, 0.054, -0.12, 0.62], gr: [3, 0.382, 0.1, 0], rl: [1, 0.238, 0.054, 0, 0.64], fe: [2, 3, 7], rund: 0.45, keil: 0.5 },
    "hyunbai": { lf: [1, 0.324, 0.034, -0.05, 0.6], gr: [3, 0.424, 0.15, -0.02], rl: [1, 0.259, 0.047, 0, 0.64], fe: [3, 2, 12], rund: 0.5, keil: 0.45 },
    "kiva": { lf: [9, 0.302, 0.054, -0.1, 0.62], gr: [10, 0.318, 0.075, 0], rl: [0, 0.238, 0.068, 0, 0.66], fe: [0, 13, 7], rund: 0.45, keil: 0.45 },
    "mazuda": { lf: [1, 0.324, 0.047, -0.12, 0.62], gr: [3, 0.424, 0.125, 0], rl: [9, 0.216, 0.074, 0, 0.64], fe: [9, 3, 12], rund: 0.6, keil: 0.45 },
    "hondara": { lf: [1, 0.324, 0.051, -0.1, 0.62], gr: [1, 0.424, 0.062, 0.02], rl: [0, 0.238, 0.068, 0.1, 0.66], fe: [0, 3, 7], rund: 0.45, keil: 0.45, chromGrill: 1 },
    "subarashi": { lf: [9, 0.281, 0.061, -0.08, 0.62], gr: [3, 0.382, 0.1, 0], rl: [3, 0.216, 0.055, 0, 0.66], fe: [2, 0, 12], rund: 0.45, keil: 0.4 },
    "dodgeon": { lf: [0, 0.324, 0.061, 0, 0.62], gr: [1, 0.509, 0.112, 0], rl: [1, 0.302, 0.068, 0, 0.62], fe: [7, 12, 0], rund: 0.25, keil: 0.3, au: "zwei" },
    "volvano": { lf: [9, 0.292, 0.061, -0.05, 0.62], gr: [6, 0.339, 0.125, 0], rl: [5, 0.108, 0.216, 0, 0.74], fe: [13, 2, 3], rund: 0.45, keil: 0.35, chromGrill: 1 },
    "jagurra": { lf: [1, 0.324, 0.047, -0.18, 0.62], gr: [8, 0.382, 0.112, 0], rl: [8, 0.259, 0.041, 0, 0.64], fe: [9, 13, 4], rund: 0.55, keil: 0.45, chromGrill: 1 },
    "land raver": { lf: [1, 0.281, 0.054, 0, 0.64], gr: [8, 0.424, 0.075, 0.02], rl: [5, 0.086, 0.162, 0, 0.74], fe: [3, 13, 2], rund: 0.3, keil: 0.2 },
    "lexor": { lf: [9, 0.324, 0.054, -0.2, 0.62], gr: [10, 0.382, 0.2, -0.04], rl: [0, 0.259, 0.061, 0.15, 0.64], fe: [3, 4, 2], rund: 0.45, keil: 0.55 },
    "teslon": { lf: [1, 0.302, 0.054, -0.15, 0.62], gr: [0], rl: [0, 0.238, 0.054, 0.1, 0.64], fe: [5, 3, 12], rund: 0.7, keil: 0.4, fi: 1, au: "kein" },
    "maserotti": { lf: [9, 0.302, 0.061, -0.12, 0.62], gr: [7, 0.318, 0.15, -0.02], rl: [0, 0.238, 0.068, 0.15, 0.64], fe: [9, 1, 4], rund: 0.55, keil: 0.45, chromGrill: 1, seite: "bullaugen", au: "vier" },
    "alfieri": { lf: [1, 0.302, 0.054, -0.15, 0.62], gr: [5, 0.424, 0.15, -0.02], rl: [9, 0.216, 0.068, 0, 0.64], fe: [5, 9, 1], rund: 0.55, keil: 0.45, chromGrill: 1 },
    "lotura": { lf: [8, 0.238, 0.068, -0.1, 0.62], gr: [9, 0.36, 0.075, -0.03], rl: [2, 0.216, 0.05, 0, 0.62], fe: [4, 9], rund: 0.6, keil: 0.5 , ch: "tropfen" },
    "koenigsvik": { lf: [8, 0.216, 0.054, -0.15, 0.62], gr: [9, 0.445, 0.075, -0.06], rl: [10, 0.259, 0.068, 0, 0.62], fe: [8, 11, 4], rund: 0.65, keil: 0.5, fi: 2 , ch: "tropfen" },
    "paganelli": { lf: [6, 0.162, 0.121, 0.15, 0.62], gr: [7, 0.233, 0.088, -0.03], rl: [2, 0.216, 0.05, 0, 0.6], fe: [11, 8, 4], rund: 0.92, keil: 0.3, au: "mitte4", fi: 2 , ch: "tropfen" },
    "bugatelli": { lf: [7, 0.302, 0.081, -0.25, 0.62], gr: [4, 0.159, 0.15, 0], rl: [1, 0.324, 0.041, 0, 0.6], fe: [9, 8, 1], rund: 0.6, keil: 0.35, fi: 2, au: "mitte2" , ch: "gt" },
    "nordpol": { lf: [2, 0.216, 0.07, 0, 0.6], gr: [9, 0.382, 0.1, 0], rl: [9, 0.216, 0.081, 0, 0.62], fe: [11, 9], rund: 0.75, keil: 0.3 },
    "oldtimer": { lf: [2, 0.216, 0.08, 0, 0.62], gr: [6, 0.233, 0.15, 0], rl: [9, 0.173, 0.068, 0, 0.66], fe: [10, 6], rund: 0.8, keil: 0.1 },
    "rennsport": { lf: [1, 0.324, 0.041, -0.2, 0.62], gr: [8, 0.445, 0.075, -0.04], rl: [8, 0.346, 0.035, 0, 0.6], fe: [8, 4], rund: 0.5, keil: 0.6, au: "mitte2" }
  };
  var MARKEN_LISTE = Object.keys(MARKE).sort(function (a, b) { return b.length - a.length; });

  // Grundcharakter je Klasse (Achsen 0..1)
  var KLASSE_FORM = {
    "Kleinwagen": ["luke", { klein: 1 }, { lang: 0.5, flach: 0.4, keil: 0.4, rund: 0.55, breit: 0.5, kab: 0.5, heck: 0.4, wild: 0.15 }],
    "Kompaktklasse": ["luke", {}, { lang: 0.5, flach: 0.45, keil: 0.45, rund: 0.5, breit: 0.5, kab: 0.5, heck: 0.45, wild: 0.2 }],
    "Mittelklasse": ["limo", {}, { lang: 0.45, flach: 0.45, keil: 0.45, rund: 0.5, breit: 0.45, kab: 0.5, heck: 0.35, wild: 0.2 }],
    "Obere Mittelklasse": ["limo", {}, { lang: 0.75, flach: 0.5, keil: 0.45, rund: 0.5, breit: 0.6, kab: 0.55, heck: 0.4, wild: 0.25 }],
    "Oberklasse": ["limo", { gross: 1 }, { lang: 0.9, flach: 0.45, keil: 0.4, rund: 0.5, breit: 0.75, kab: 0.6, heck: 0.35, wild: 0.25 }],
    "Luxusklasse": ["lux", {}, { lang: 0.6, flach: 0.3, keil: 0.2, rund: 0.45, breit: 0.7, kab: 0.6, heck: 0.3, wild: 0.15 }],
    "SUV": ["suv", {}, { lang: 0.5, flach: 0.45, keil: 0.45, rund: 0.5, breit: 0.5, kab: 0.5, heck: 0.4, wild: 0.35 }],
    "Sportwagen": ["front", {}, { lang: 0.45, flach: 0.5, keil: 0.5, rund: 0.5, breit: 0.5, kab: 0.5, heck: 0.6, wild: 0.4 }],
    "Supersportwagen": ["mitte", {}, { lang: 0.5, flach: 0.6, keil: 0.6, rund: 0.45, breit: 0.6, kab: 0.45, heck: 0.6, wild: 0.6 }],
    "Hypercar": ["mitte", {}, { lang: 0.6, flach: 0.75, keil: 0.6, rund: 0.5, breit: 0.75, kab: 0.4, heck: 0.65, wild: 0.75 }],
    "Sonderfahrzeug": ["front", {}, { lang: 0.5, flach: 0.5, keil: 0.4, rund: 0.6, breit: 0.5, kab: 0.5, heck: 0.6, wild: 0.4 }]
  };

  /* Modelle mit eigener Form oder besonderen Merkmalen. f = Grundform, o = Formschalter, a = Achsen, s = Stil, x = Extras.
     Extras: fl = Serienflügel 1-4, finne, hutze (Dach), dom (Haubenbuckel), kiemen, bullaugen, cline, offen (1 Roadster, 2 ohne Scheibe),
     tueren, dach (Kontrastdach), lamellen (Heckgitter), entluefter (Haube), au = Auspuff, ersatzrad, fe = Felge */
  var MODELL = {
    // Kleinwagen
    "fiato 550": { f: "knubbel", a: { lang: 0.05 }, s: { lf: [2, 0.2, 0.07, 0, 0.6] }, x: { tueren: 2 } },
    "minimo coopar": { f: "luke", o: { kurz: 1 }, a: { lang: 0.2, rund: 0.5, keil: 0.1 }, x: { tueren: 2, dach: 1 } },
    "volkswerk upp": { f: "kasten", a: { lang: 0 } },
    "fiato pando": { f: "kasten", a: { lang: 0.3 }, s: { lf: [0, 0.22, 0.05, 0, 0.62] } },
    "fiato unno": { f: "kasten", s: { lf: [0, 0.24, 0.045, 0, 0.62], gr: [1, 0.36, 0.05, 0.02] } },
    "reneau twingu": { f: "knubbel", a: { lang: 0.2 }, s: { lf: [8, 0.2, 0.05, 0.15, 0.62] } },
    "reneau r6": { f: "kasten", a: { lang: 0.6 }, s: { lf: [0, 0.22, 0.05, 0, 0.62], rl: [5, 0.08, 0.1, 0, 0.7] }, x: { tueren: 2 } },
    "volkswerk bietle": { f: "kaefer", s: { lf: [2, 0.2, 0.08, 0, 0.62], rl: [8, 0.12, 0.05, 0, 0.6], gr: [0] }, x: { tueren: 2 } },
    "peugette 206 gti": { a: { wild: 0.7, flach: 0.6 }, x: { tueren: 2 } },
    "alfieri mitto": { a: { rund: 0.7 }, x: { tueren: 2 } },
    "nissato mikra": { a: { rund: 0.85 }, s: { lf: [8, 0.22, 0.05, 0.2, 0.62] } },
    "hondara jazzo": { f: "van", o: { klein: 1 }, a: { lang: 0.2 } },
    "forden kah": { a: { rund: 0.8, lang: 0.1 }, x: { tueren: 2 } },
    // Kompaktklasse
    "volkswerk golv gtx": { a: { wild: 0.75, flach: 0.6 }, s: { fe: 4 } },
    "volkswerk iq3": { a: { rund: 0.7 }, s: { gr: [0], rl: [1, 0.24, 0.035, 0, 0.64] } },
    "bavarum 2ser": { f: "front", a: { lang: 0.15, flach: 0.35, wild: 0.3 } },
    "mercadi bklass": { f: "van", o: { klein: 1 } },
    "mercadi vklass": { f: "van", o: { gross: 1 } },
    "orpel zafiro": { f: "van" },
    "orpel kadet": { f: "kasten", a: { lang: 0.8 }, s: { lf: [0, 0.26, 0.045, 0, 0.62], gr: [1, 0.36, 0.05, 0.02] } },
    "skodar octavio": { f: "limo", a: { heck: 0.75, lang: 0.2 } },
    "toyomi corrola": { f: "limo", a: { lang: 0.1 } },
    "toyomi prio": { a: { keil: 1, heck: 0.9, rund: 0.6 } },
    "fiato doblo": { f: "van", o: { kasten: 1 } },
    "fiato multiplo": { f: "van", a: { lang: 0.1, kab: 0.2 }, s: { lf: [8, 0.2, 0.05, 0, 0.6] } },
    "minimo clubmen": { f: "kombi", o: { klein: 1 }, x: { dach: 1 } },
    "chevalet bolte": { a: { rund: 0.7 }, s: { gr: [11, 0.3, 0.03, 0.03] } },
    "reneau espass": { f: "van", a: { lang: 0.6 } },
    "reneau kangu": { f: "van", o: { kasten: 1 } },
    "peugette 309": { f: "kasten", a: { lang: 0.6 }, s: { lf: [0, 0.26, 0.045, 0, 0.62] } },
    "kiva nirro": { f: "suv", o: { klein: 1 } },
    "subarashi imprezza": { f: "limo", a: { lang: 0.1 }, x: { dom: 0.04 } },
    "hondara civik": { a: { keil: 0.7 } },
    // Mittelklasse und Obere Mittelklasse
    "teslon modul 3": { a: { heck: 0.65, rund: 0.75 }, s: { gr: [0] } },
    "audela b5": { a: { heck: 0.95 } },
    "bavarum 4ser": { a: { heck: 0.9 }, s: { gr: [2, 0.36, 0.14, -0.04] } },
    "mercadi clo": { a: { heck: 0.85, keil: 0.7, rund: 0.7 } },
    "volvano v61": { f: "kombi" },
    "volkswerk pasat": { f: "kombi" },
    "peugette 509": { a: { heck: 0.95, flach: 0.7 } },
    "alfieri giulio": { a: { wild: 0.55 } },
    "forden mondio": { a: { heck: 0.75 } },
    "subarashi legaci": { f: "kombi" },
    "mercadi clz": { a: { heck: 1, keil: 0.6, flach: 0.75 } },
    "volkswerk arteno": { a: { heck: 1, flach: 0.65 } },
    "audela b7": { a: { heck: 1, flach: 0.6 } },
    "kiva stingar": { a: { heck: 1, wild: 0.6, flach: 0.7 } },
    "bavarum 6ser": { a: { heck: 0.85 } },
    "chevalet impalo": { a: { lang: 1, rund: 0.3, keil: 0.2 } },
    "skodar superbo": { a: { heck: 0.7 } },
    "orpel insignio": { a: { heck: 0.8 } },
    // Oberklasse
    "bavarum 7ser": { f: "lux", a: { lang: 0.5 }, s: { gr: [2, 0.38, 0.17, -0.04] } },
    "mercadi sklass": { f: "lux", a: { lang: 0.5 } },
    "porzano panamora": { f: "limo", a: { heck: 1, flach: 0.85, wild: 0.6, keil: 0.6 } },
    "porzano panamora turbo": { f: "limo", a: { heck: 1, flach: 0.9, wild: 0.8, keil: 0.6 }, x: { fl: 1 } },
    "teslon modul s": { a: { heck: 1, rund: 0.75 }, s: { gr: [0] } },
    "audela etran gt": { a: { heck: 1, flach: 1, wild: 0.7, keil: 0.7 }, s: { gr: [3, 0.36, 0.1, -0.06], rl: [1, 0.26, 0.03, 0, 0.62] } },
    "porzano taykan": { a: { heck: 0.9, flach: 1, wild: 0.6, rund: 0.7 }, s: { lf: [7, 0.2, 0.05, -0.1, 0.62] } },
    "volkswerk pheton": { f: "lux", a: { lang: 0.3 } },
    "audela b8": { f: "lux", a: { lang: 0.4, keil: 0.6 } },
    "aston merton rapido": { f: "limo", a: { heck: 1, flach: 0.9, wild: 0.6, rund: 0.7 } },
    "lexor lz 500": { f: "lux", a: { lang: 0.4 } },
    // Luxusklasse
    "rolls-reign phantum": { a: { lang: 1, flach: 0, rund: 0.3 } },
    "rolls-reign ghoust": { a: { lang: 0.55 } },
    "rolls-reign wraiff": { f: "gt", a: { lang: 0.8, heck: 1, rund: 0.55 }, x: { tueren: 2 } },
    "rolls-reign daun": { f: "gt", a: { lang: 0.8, rund: 0.55 }, x: { tueren: 2, offen: 1 } },
    "rolls-reign silver seraph": { a: { lang: 0.6, rund: 0.5 }, s: { lf: [3, 0.3, 0.055, 0, 0.6] } },
    "rolls-reign cullinen": { f: "suv", o: { gross: 1, kasten: 1 }, a: { lang: 1, keil: 0 } },
    "bentlow bentaiga": { f: "suv", o: { gross: 1 }, a: { rund: 0.6 } },
    "bentlow continental gx": { f: "gt", a: { lang: 0.75, rund: 0.7, wild: 0.5 }, x: { tueren: 2 } },
    "bentlow continental gxc": { f: "gt", a: { lang: 0.75, rund: 0.7, wild: 0.5 }, x: { tueren: 2, offen: 1 } },
    "bentlow flying spor": { a: { lang: 0.5, heck: 0.6, rund: 0.6 } },
    "bentlow mulsane": { a: { lang: 0.8, rund: 0.35 } },
    "mercadi maybock": { a: { lang: 0.9 }, x: { dach: 1 } },
    // SUV
    "volkswerk trock": { o: { klein: 1 }, a: { heck: 0.6 } }, "orpel mocca": { o: { klein: 1 } }, "nissato juko": { o: { klein: 1 }, a: { rund: 0.85, heck: 0.7 } },
    "reneau capter": { o: { klein: 1 } }, "peugette 2009": { o: { klein: 1 } }, "audela q2": { o: { klein: 1 } }, "bavarum y1": { o: { klein: 1 } },
    "skodar kamik": { o: { klein: 1 } }, "siesto arono": { o: { klein: 1 } }, "hyunbai cona": { o: { klein: 1 }, s: { lf: [10, 0.28, 0.03, 0, 0.62] } },
    "forden pumo": { o: { klein: 1 }, a: { rund: 0.75 } }, "toyomi chq": { f: "suvcoupe", o: { klein: 1 }, a: { keil: 0.9 } }, "lexor uy": { o: { klein: 1 } },
    "land raver evoc": { f: "suvcoupe", o: { klein: 1 }, a: { keil: 0.9 } }, "volvano xc41": { o: { klein: 1 } }, "mazuda cy30": { o: { klein: 1 } },
    "subarashi xw": { o: { klein: 1 } }, "minimo countriman": { o: { klein: 1 }, a: { keil: 0.1 }, x: { dach: 1 } },
    "volkswerk touaregg": { o: { gross: 1 } }, "bavarum y7": { o: { gross: 1, kasten: 1 }, s: { gr: [2, 0.4, 0.17, -0.02] } }, "audela p8": { f: "suvcoupe", o: { gross: 1 } },
    "mercadi glx": { o: { gross: 1 } }, "mercadi glz": { o: { gross: 1 } }, "chevalet tahoo": { o: { gross: 1, kasten: 1 }, a: { lang: 1 } }, "forden explorar": { o: { gross: 1 } },
    "volvano xc91": { o: { gross: 1 } }, "skodar kodjak": { o: { gross: 1 } }, "hyunbai santa fi": { o: { gross: 1, kasten: 1 } }, "kiva sorrento": { o: { gross: 1 } },
    "dodgeon durrango": { o: { gross: 1 }, a: { wild: 0.7 } }, "land raver range raver": { o: { gross: 1, kasten: 1 }, a: { lang: 0.8, keil: 0.1 } },
    "land raver discovary": { o: { gross: 1, kasten: 1 }, x: { dach: 1 } }, "teslon modul x": { o: { gross: 1 }, a: { rund: 0.8, kab: 0.2 } },
    "teslon modul y": { a: { rund: 0.8, heck: 0.6 } }, "lexor ry 450": { o: { gross: 1 } }, "maserotti levanto": { a: { heck: 0.7, wild: 0.6 } },
    "porzano cayanne": { o: { gross: 1 }, a: { heck: 0.6, wild: 0.6 } }, "porzano macano": { a: { heck: 0.7, wild: 0.6, flach: 0.7 } },
    "ferrazzi purosangre": { f: "suvcoupe", a: { flach: 1, wild: 0.9, lang: 0.8 } }, "lambrucci urrus": { f: "suvcoupe", a: { flach: 0.9, wild: 0.9 } },
    "lambrucci urrus performante": { f: "suvcoupe", a: { flach: 1, wild: 1 }, x: { dom: 0.03 } }, "aston merton dby": { f: "suvcoupe", a: { wild: 0.8 } },
    "bavarum y6": { f: "suvcoupe", o: { gross: 1 } }, "bavarum y5": { o: { gross: 1 } }, "audela p7": { o: { gross: 1 } }, "mercadi glo": { o: { gross: 1 } },
    "land raver velarr": { a: { keil: 0.8, flach: 0.8, rund: 0.7 } }, "jagurra fpase": { a: { wild: 0.6 } },
    "mercadi gklass": { f: "gelaende", o: { kasten: 1 }, s: { lf: [2, 0.2, 0.08, 0, 0.62], gr: [1, 0.34, 0.12, 0.02] }, x: { ersatzrad: 1 } },
    "mercadi gklass amj": { f: "gelaende", o: { kasten: 1 }, a: { wild: 1 }, s: { lf: [2, 0.2, 0.08, 0, 0.62], gr: [6, 0.3, 0.12, 0.02] }, x: { ersatzrad: 1, au: "vier" } },
    "land raver defendor": { f: "gelaende", s: { lf: [8, 0.18, 0.07, 0, 0.62] }, x: { dach: 1, ersatzrad: 1 } },
    "forden bronko": { f: "gelaende", s: { lf: [2, 0.2, 0.075, 0, 0.64], gr: [1, 0.5, 0.11, 0.02] }, x: { ersatzrad: 1, dach: 1 } },
    "toyomi land cruzer": { f: "gelaende", o: { gross: 1 }, s: { lf: [0, 0.28, 0.05, 0, 0.62], gr: [1, 0.46, 0.11, 0.02] } },
    "nissato patrole": { f: "gelaende", o: { gross: 1 } },
    "toyomi hilex": { f: "pickup", a: { lang: 0.3 } }, "forden f151": { f: "pickup", a: { lang: 1, wild: 0.6 }, s: { gr: [1, 0.48, 0.15, 0.02] } },
    "forden rangar": { f: "pickup", a: { lang: 0.3 } }, "chevalet silverada": { f: "pickup", a: { lang: 1, wild: 0.6 }, s: { gr: [1, 0.48, 0.16, 0.02] } },
    "dodgeon rham": { f: "pickup", a: { lang: 0.9, wild: 0.9 }, s: { gr: [1, 0.46, 0.16, 0.02] } },
    "teslon cyberlaster": { f: "cyber", s: { lf: [10, 0.3, 0.012, 0, 0.62], rl: [1, 0.3, 0.012, 0, 0.6], gr: [0] } },
    // Sportwagen
    "toyomi sapra": { a: { rund: 0.8, keil: 0.6, lang: 0.2 } },
    "forden mustong": { f: "muscle", a: { heck: 0.9 }, s: { rl: [7, 0.16, 0.06, 0, 0.62] } },
    "forden capro": { f: "front", a: { heck: 0.9, keil: 0.3, rund: 0.3 }, s: { lf: [0, 0.26, 0.045, 0, 0.62] } },
    "forden thunderbord": { f: "gt", a: { rund: 0.8, lang: 0.4 }, s: { lf: [2, 0.2, 0.07, 0, 0.6], gr: [7, 0.24, 0.07, 0.0] }, x: { offen: 1 } },
    "chevalet corvetto": { a: { keil: 0.85, lang: 0.6, flach: 0.75, kab: 0.75, heck: 0.9, wild: 0.6 } },
    "chevalet camarro": { f: "muscle", a: { flach: 0.7 } },
    "nissato gts": { a: { rund: 0.3, keil: 0.3, wild: 0.7, breit: 0.8 }, s: { rl: [10, 0.24, 0.05, 0, 0.62] }, x: { fl: 1 } },
    "nissato 370y": { a: { rund: 0.8, lang: 0.2 } },
    "nissato skylane": { a: { heck: 0.7, rund: 0.4 }, s: { rl: [10, 0.24, 0.05, 0, 0.62] }, x: { fl: 1 } },
    "bavarum n3": { f: "limo", a: { wild: 0.8, flach: 0.6 }, x: { au: "vier" } }, "bavarum n5": { f: "limo", a: { wild: 0.85, lang: 0.7 }, x: { au: "vier" } },
    "bavarum n2": { a: { lang: 0.1, wild: 0.7 }, x: { au: "vier" } }, "bavarum n4": { a: { lang: 0.3, wild: 0.7 }, s: { gr: [2, 0.34, 0.14, -0.04] }, x: { au: "vier" } },
    "bavarum n8": { f: "gt", a: { wild: 0.8 }, x: { au: "vier" } }, "bavarum 8ser": { f: "gt" },
    "bavarum j8": { f: "mitte", a: { rund: 0.6, keil: 0.6, wild: 0.4 }, s: { lf: [9, 0.3, 0.03, -0.2, 0.62], rl: [4, 0.26, 0.05, -0.2, 0.62] } },
    "bavarum y4": { f: "suvcoupe", o: { klein: 1 } },
    "audela sr6": { f: "mitte", a: { rund: 0.45, wild: 0.5 }, x: { kiemen: 0 } }, "audela sr4": { f: "mitte", a: { rund: 0.45, wild: 0.4, lang: 0.3 } },
    "audela tx": { f: "front", a: { rund: 1, lang: 0, keil: 0.3 }, s: { lf: [9, 0.26, 0.04, -0.1, 0.62] } },
    "mercadi amj gt": { f: "gt", a: { lang: 0.6, wild: 0.7, rund: 0.75 }, s: { gr: [6, 0.32, 0.1, -0.02] } },
    "mercadi sll": { f: "gt", a: { lang: 0.6 }, x: { offen: 1 } }, "mercadi slx": { f: "front", a: { lang: 0.1, rund: 0.7 }, x: { offen: 1 } },
    "porzano 719 kayman": { f: "mitte", a: { rund: 0.7, flach: 0.4, wild: 0.3, lang: 0.1, keil: 0.4 } },
    "porzano 912": { f: "heck" }, "porzano 912 turbo": { f: "heck", a: { wild: 0.9, breit: 1 }, x: { fl: 1 } },
    "porzano 912 gt3": { f: "heck", a: { wild: 1 }, x: { fl: 3 } },
    "porzano boxter": { f: "mitte", a: { rund: 0.7, flach: 0.4, wild: 0.3, lang: 0.1, keil: 0.4 }, x: { offen: 1 } },
    "ferrazzi romo": { f: "gt", a: { rund: 0.8, wild: 0.4 }, s: { lf: [1, 0.3, 0.02, -0.1, 0.62], gr: [8, 0.4, 0.06, -0.02] } },
    "ferrazzi testarosso": { f: "mitte", a: { keil: 0.8, rund: 0.25, breit: 1, wild: 0.6 }, s: { lf: [1, 0.3, 0.035, 0, 0.62], rl: [7, 0.3, 0.05, 0, 0.6] }, x: { kiemen: 1 } },
    "ferrazzi califurnia": { f: "gt", a: { rund: 0.75 }, x: { offen: 1 } }, "ferrazzi portofina": { f: "gt", a: { rund: 0.75, wild: 0.4 } },
    "ferrazzi 600 gtb": { f: "gt", a: { rund: 0.7, wild: 0.6 }, s: { rl: [9, 0.2, 0.065, 0, 0.6] } },
    "ferrazzi gtc5 lusso": { f: "gt", o: { lang: 1 }, a: { rund: 0.7, heck: 0.2 }, x: { kombi: 1 } },
    "aston merton dc11": { f: "gt", a: { lang: 0.6 } }, "aston merton vantago": { f: "front", a: { wild: 0.6, rund: 0.75 } },
    "aston merton vanquisch": { f: "gt", a: { wild: 0.7, flach: 0.7 } },
    "volkswerk golv r": { f: "luke", a: { wild: 0.85, flach: 0.65 }, s: { fe: 4 }, x: { au: "vier" } },
    "volkswerk sciroko": { f: "luke", a: { flach: 0.9, keil: 0.7, wild: 0.5, heck: 0.8 }, x: { tueren: 2 } },
    "mazuda my5": { f: "front", a: { lang: 0, rund: 0.85, flach: 0.6 }, s: { gr: [9, 0.3, 0.06, -0.02] }, x: { offen: 1 } },
    "mazuda ry7": { f: "front", a: { lang: 0.2, rund: 0.85, keil: 0.7 }, s: { lf: [1, 0.24, 0.025, 0, 0.6], rl: [8, 0.32, 0.03, 0, 0.6] }, x: { fl: 1 } },
    "mazuda ry8": { f: "front", a: { lang: 0.4, rund: 0.6 } },
    "hondara civik type r": { f: "luke", a: { wild: 1, flach: 0.7 }, s: { fe: 7 }, x: { fl: 3, au: "mitte2", entluefter: 1 } },
    "hondara s2001": { f: "front", a: { lang: 0.1, rund: 0.55, keil: 0.6 }, x: { offen: 1 } },
    "hondara preludio": { f: "front", a: { keil: 0.6, rund: 0.4 } },
    "subarashi wry sti": { f: "limo", a: { wild: 0.9, lang: 0.1 }, s: { fe: 11 }, x: { fl: 3, dom: 0.05, au: "vier" } },
    "subarashi bry": { f: "front", a: { lang: 0.1, rund: 0.6 } }, "toyomi gr87": { f: "front", a: { lang: 0.1, rund: 0.6 } },
    "toyomi celika": { f: "front", a: { rund: 0.7, heck: 1 } }, "toyomi mr3": { f: "mitte", a: { rund: 0.8, lang: 0, wild: 0.1, flach: 0.2 }, x: { offen: 1 } },
    "dodgeon challenga": { f: "muscle", a: { heck: 0.5, lang: 0.8 } }, "dodgeon chargor": { f: "muscle", o: { vier: 1 }, a: { lang: 1, heck: 0.4 } },
    "jagurra ftyp": { f: "front", a: { rund: 0.8, keil: 0.6, wild: 0.6 } },
    "jagurra xkq": { f: "gt", o: { lang: 1 }, a: { rund: 1, keil: 0.2, flach: 0.6 }, s: { lf: [2, 0.2, 0.07, 0, 0.6], gr: [7, 0.18, 0.08, -0.02], rl: [9, 0.16, 0.04, 0, 0.62] }, x: { tueren: 2 } },
    "lexor lc 501": { f: "gt", a: { wild: 0.6, keil: 0.6 } },
    "lotura emiro": { f: "mitte", a: { wild: 0.4, lang: 0.3 } }, "lotura elisa": { f: "mitte", a: { lang: 0, rund: 0.85, wild: 0.1, flach: 0.3 }, x: { offen: 1 } },
    "lotura exigo": { f: "mitte", a: { lang: 0, wild: 0.8 }, x: { fl: 2 } }, "lotura evoro": { f: "mitte", a: { wild: 0.6 } },
    "lotura espritt": { f: "mitte", a: { keil: 1, rund: 0, wild: 0.3 }, s: { lf: [1, 0.28, 0.025, 0, 0.62], rl: [0, 0.28, 0.05, 0, 0.62] } },
    "teslon roadstar": { f: "front", a: { rund: 0.9, keil: 0.5 }, s: { gr: [0] }, x: { offen: 1 } },
    "maserotti granturisma": { f: "gt", a: { rund: 0.75 } },
    "alfieri 4d": { f: "mitte", a: { lang: 0, rund: 0.7, wild: 0.3 }, s: { lf: [6, 0.14, 0.06, 0, 0.62] } },
    "orpel manto": { f: "front", a: { keil: 0.4, rund: 0.2 }, s: { lf: [0, 0.26, 0.04, 0, 0.62] } },
    "fiato spidar 124": { f: "front", a: { lang: 0.1, rund: 0.7 }, s: { gr: [3, 0.3, 0.07, 0.0] }, x: { offen: 1 } },
    "minimo jcv": { f: "luke", o: { klein: 1, kurz: 1 }, a: { wild: 0.8, lang: 0.3 }, x: { tueren: 2, dach: 1, fl: 1 } },
    "peugette rcx": { f: "front", a: { rund: 0.85, lang: 0.1 } },
    "hyunbai i31 n": { f: "luke", a: { wild: 0.85, flach: 0.6 }, x: { fl: 1 } },
    "reneau alpin a111": { f: "mitte", a: { lang: 0, rund: 0.85, wild: 0.2, flach: 0.25 }, s: { lf: [3, 0.26, 0.05, 0, 0.6], rl: [6, 0.18, 0.03, 0.5, 0.62] } },
    "mclarin gtz": { f: "mitte", a: { lang: 0.8, wild: 0.3, rund: 0.8 } },
    // Supersportwagen
    "audela s8": { f: "mitte", a: { rund: 0.45, wild: 0.6 } },
    "lambrucci huracano": { a: { lang: 0.3 } }, "lambrucci huracano sto": { a: { lang: 0.3, wild: 1 }, x: { finne: 1, fl: 2, hutze: 1 } },
    "lambrucci aventadoro": { a: { lang: 0.7, wild: 0.85 } }, "lambrucci revuelta": { a: { lang: 0.75, wild: 0.9 }, s: { lf: [5, 0.36, 0.04, -0.35, 0.6] } },
    "lambrucci contach": { a: { keil: 1, lang: 0.3, rund: 0, flach: 0.8 }, s: { lf: [1, 0.3, 0.025, 0, 0.62], rl: [0, 0.3, 0.05, 0, 0.62] }, x: { lamellen: 1 } },
    "lambrucci galardo": { a: { lang: 0.2, wild: 0.5 } }, "lambrucci murcelago": { a: { lang: 0.6, wild: 0.6 } },
    "lambrucci diabolo": { a: { lang: 0.6, rund: 0.25, wild: 0.6 }, s: { lf: [0, 0.3, 0.03, 0, 0.62], rl: [2, 0.24, 0.05, 0, 0.62] } },
    "ferrazzi 489 gtb": { a: { wild: 0.6 } }, "ferrazzi f9 tributo": { a: { wild: 0.65 }, x: { lamellen: 1 } },
    "ferrazzi 813 superfast": { f: "gt", a: { lang: 0.9, wild: 0.6 } }, "ferrazzi sf91 stradale": { a: { wild: 0.75, keil: 0.7 } },
    "ferrazzi f41": { a: { keil: 0.9, rund: 0.15, wild: 0.8 }, s: { lf: [0, 0.28, 0.035, 0, 0.62] }, x: { fl: 2, lamellen: 1 } },
    "ferrazzi f51": { a: { rund: 0.7, wild: 0.8 }, x: { fl: 2, offen: 1 } },
    "ferrazzi 459 italia": { a: { wild: 0.55 } }, "ferrazzi 297 gtb": { a: { lang: 0.2, wild: 0.5 } },
    "mclarin 721s": { a: { wild: 0.6 } }, "mclarin 766lt": { a: { wild: 0.85 }, x: { fl: 1 } }, "mclarin 571s": { a: { lang: 0.3, wild: 0.5 } },
    "mclarin 601lt": { a: { lang: 0.4, wild: 0.8 }, x: { fl: 1 } }, "mclarin artora": { a: { lang: 0.3, wild: 0.4, rund: 0.9 } },
    "forden gtx": { f: "mitte", a: { lang: 0.8, wild: 0.8, keil: 0.6, heck: 1 }, s: { lf: [9, 0.28, 0.03, -0.25, 0.62], rl: [9, 0.2, 0.07, 0, 0.6] } },
    "mercadi slz amj": { f: "gt", o: { lang: 1 }, a: { wild: 0.8, rund: 0.65, kab: 1 }, s: { gr: [1, 0.36, 0.1, -0.02] }, x: { tueren: 2 } },
    "maserotti mc21": { f: "mitte", a: { rund: 0.7, wild: 0.6 } }, "maserotti mc13": { f: "mitte", a: { lang: 1, wild: 0.9 }, x: { fl: 3 } },
    "chevalet corvett z7": { f: "mitte", a: { keil: 0.85, wild: 0.7, rund: 0.3 } },
    "porzano carrera gx": { f: "mitte", a: { lang: 0.8, flach: 1, rund: 0.75, wild: 0.6 } },
    "porzano 960": { f: "heck", a: { wild: 1, breit: 1, rund: 1 }, x: { fl: 1 } },
    "aston merton dbz": { f: "gt", a: { wild: 0.8, lang: 0.7 } }, "hondara nsy": { f: "mitte", a: { wild: 0.6, keil: 0.6 } },
    "dodgeon vyper": { f: "gt", o: { lang: 1 }, a: { wild: 0.9, rund: 0.7, kab: 1 }, x: { dom: 0.03, entluefter: 1 } },
    "dodgeon demmon": { f: "muscle", a: { wild: 1 }, x: { dom: 0.07 } },
    "jagurra xj221": { f: "mitte", a: { lang: 1, rund: 0.85, wild: 0.4, keil: 0.4 } },
    "lexor lfb": { f: "front", a: { keil: 0.8, wild: 0.8, rund: 0.4 }, x: { au: "mitte2" } },
    "alfieri 8d": { f: "gt", a: { rund: 1, wild: 0.5 }, s: { rl: [9, 0.18, 0.06, 0, 0.6] } },
    // Hypercars
    "porzano 919 spider": { a: { rund: 0.75, flach: 0.9, wild: 0.6 }, s: { lf: [8, 0.16, 0.05, 0.1, 0.62], rl: [1, 0.3, 0.02, 0, 0.6] }, x: { offen: 1 } },
    "mclarin p2": { a: { rund: 0.95, wild: 0.8, keil: 0.5 }, x: { fl: 2 } },
    "ferrazzi laferrali": { a: { rund: 0.85, keil: 0.75, wild: 0.75 }, s: { gr: [9, 0.36, 0.09, -0.02] } },
    "paganelli huayro": { a: { lang: 0.4 } }, "paganelli huayro bc": { a: { lang: 0.45, wild: 0.95 }, x: { fl: 3 } },
    "paganelli zonta": { a: { lang: 0.2, flach: 0.6 }, x: { hutze: 1 } }, "paganelli utopio": { a: { lang: 0.5, wild: 0.6 } },
    "koenigsvik jessko": { a: { wild: 1 }, x: { fl: 4 } }, "koenigsvik agero": { a: { wild: 0.8 }, x: { fl: 2 } },
    "koenigsvik regero": { a: { wild: 0.6, rund: 0.75 } }, "koenigsvik ccz": { a: { wild: 0.6, lang: 0.2, rund: 0.6 }, x: { fl: 1 } },
    "koenigsvik gemero": { a: { flach: 0.2, lang: 0.8, wild: 0.5, kab: 0.9 } }, "koenigsvik una1": { a: { wild: 1 }, x: { fl: 3, hutze: 1 } },
    "bugatelli veyran": { a: { rund: 0.9, flach: 0.45, keil: 0.3, wild: 0.5 }, s: { lf: [8, 0.22, 0.05, -0.2, 0.62], rl: [2, 0.26, 0.05, 0, 0.6] }, x: { cline: 1 } },
    "bugatelli veyran super sport": { a: { rund: 0.9, flach: 0.55, keil: 0.4, wild: 0.7, lang: 0.75 }, s: { lf: [8, 0.22, 0.05, -0.2, 0.62], rl: [2, 0.26, 0.05, 0, 0.6] }, x: { cline: 1 } },
    "bugatelli chiran": { a: { rund: 0.75, flach: 0.5, wild: 0.6 }, x: { cline: 2 } },
    "bugatelli chiran super sport": { a: { rund: 0.75, flach: 0.6, wild: 0.75, lang: 1 }, x: { cline: 2, lamellen: 1 } },
    "bugatelli divvo": { a: { keil: 0.7, wild: 0.95, rund: 0.5 }, s: { lf: [6, 0.12, 0.085, 0, 0.66], rl: [7, 0.3, 0.06, 0, 0.6] }, x: { cline: 2, finne: 1, fl: 2 } },
    "bugatelli centodiecci": { a: { keil: 0.8, rund: 0.35, wild: 0.8 }, s: { lf: [1, 0.3, 0.03, -0.05, 0.62], rl: [10, 0.26, 0.05, 0, 0.6] }, x: { bullaugen: 5, fl: 1 } },
    "bugatelli eb111": { a: { keil: 0.85, rund: 0.3, wild: 0.5, flach: 0.6 }, s: { lf: [0, 0.3, 0.04, 0, 0.62], rl: [2, 0.24, 0.05, 0, 0.6] }, x: { bullaugen: 5 } },
    "bugatelli tourbilon": { a: { rund: 0.8, wild: 0.7, lang: 0.7 }, s: { lf: [6, 0.12, 0.08, 0, 0.66] }, x: { cline: 1 } },
    "bugatelli bolido": { typ: "proto" },
    "lambrucci sioan": { a: { wild: 0.8 }, x: { lamellen: 1 } }, "lambrucci venenno": { a: { wild: 1, keil: 1, flach: 1 }, x: { finne: 1, fl: 3, lamellen: 1 } },
    "lambrucci centenaro": { a: { wild: 0.9, lang: 0.8 }, x: { fl: 1, lamellen: 1 } },
    "ferrazzi enzio": { a: { keil: 0.5, wild: 0.85, rund: 0.6 }, s: { gr: [9, 0.3, 0.1, -0.04], rl: [2, 0.24, 0.06, 0, 0.6] }, x: { fl: 1 } },
    "ferrazzi daytonna sp3": { a: { rund: 0.85, wild: 0.6 }, s: { lf: [1, 0.3, 0.02, -0.05, 0.62], rl: [8, 0.34, 0.015, 0, 0.6] }, x: { offen: 1, lamellen: 1 } },
    "mclarin sennah": { a: { wild: 1, keil: 0.7 }, x: { fl: 4 } }, "mclarin speedtale": { o: { lang: 1 }, a: { rund: 1, lang: 1, wild: 0.3, flach: 0.6 } },
    "aston merton valkire": { a: { rund: 1, flach: 1, wild: 1, keil: 0.6 }, s: { lf: [1, 0.24, 0.02, -0.2, 0.6], rl: [8, 0.3, 0.012, 0, 0.6], gr: [8, 0.36, 0.06, -0.05] } },
    "bentlow bacalor": { f: "gt", a: { rund: 0.85, lang: 0.6 }, x: { offen: 2, tueren: 2 } },
    "lotura evijo": { a: { rund: 0.7, flach: 1, wild: 0.8 }, s: { lf: [1, 0.24, 0.018, -0.1, 0.62], rl: [8, 0.3, 0.015, 0, 0.6] } },
    // Sonderfahrzeuge
    "nordpol lebkuchenflitzer": { f: "knubbel", x: { tueren: 2 } }, "nordpol rentierroadster": { f: "front", a: { rund: 0.8 }, x: { offen: 1 } },
    "nordpol weihnachtsschlitten gt": { f: "mitte", a: { rund: 0.8, wild: 0.6 }, x: { fl: 1 } },
    "oldtimer scheunenfund kaefero": { f: "kaefer", x: { tueren: 2 } }, "oldtimer scheunenfund pullmann": { f: "lux", a: { rund: 0.8, lang: 0.6 } },
    "rennsport pokallegende gt": { f: "mitte", a: { wild: 0.9 }, x: { fl: 3 } }
  };

  // Grundform → Maße (alles in Metern). A = Achsen 0..1, o = Formschalter
  function r0(a) { return clamp(1 - a.heck * 0.6 - a.keil * 0.3 + a.rund * 0.2, 0, 1); }
  function formMasse(form, A, o) {
    var D = { gap: 0.06, kArch: 0.09, tumble: 0.045, rBot: 0.07, wA: 0.075, wC: 0.085, wRoof: 0.055, doors: 2, ridge: 0, skirt: 0.16, hoodDrop: 0.3 }, a = A, l = lerp;
    if (form === "mitte") {
      D.L = l(4.3, 4.85, a.lang) + (o.lang ? 0.35 : 0); D.W = l(1.88, 2.07, a.breit);
      D.R = l(0.33, 0.355, a.lang); D.Rr = D.R + l(0.01, 0.03, a.wild); D.tw = l(0.245, 0.28, a.breit); D.twr = D.tw + l(0.035, 0.07, a.wild); D.aspekt = l(0.35, 0.3, a.wild);
      D.wb = l(2.48, 2.78, a.lang); D.ovF = l(0.98, 1.1, a.lang);
      D.clear = l(0.135, 0.105, a.flach); D.bumpF = l(0.2, 0.15, a.flach); D.bumpR = l(0.34, 0.26, a.flach);
      D.roof = l(1.24, 1.08, a.flach);
      D.noseY = l(0.6, 0.42, a.flach * 0.45 + a.keil * 0.55); D.cowl = l(0.88, 0.75, a.flach) - 0.03 * a.keil;
      D.beltF = D.cowl + 0.035; D.beltR = D.beltF + l(0.01, 0.11, a.keil);
      D.ws = l(-0.15, 0.22, a.kab); D.wsLen = l(0.72, 0.95, a.keil * 0.6 + a.flach * 0.4); D.roofLen = l(0.55, 0.26, a.keil);
      D.rwLen = l(0.7, 1.3, a.heck); D.rwBase = D.beltR + l(0.03, -0.01, a.heck); D.deck = D.rwBase - 0.015; D.tail = l(0.8, 0.95, a.keil * 0.7 + a.wild * 0.3);
      D.taperF = l(0.76, 0.58, a.keil); D.taperR = l(0.88, 0.76, a.keil); D.waist = l(0.95, 0.88, a.breit * 0.5 + a.wild * 0.5);
      D.ghB = l(0.84, 0.76, a.rund); D.ghR = l(0.62, 0.5, a.rund);
      D.rTop = l(0.05, 0.17, a.rund) * (1 - 0.45 * a.keil); D.capR = l(0.05, 0.16, a.rund) * (1 - 0.3 * a.keil); D.crown = l(0.03, 0.08, a.rund); D.kBlend = l(0.04, 0.09, a.rund);
      D.cabK = l(0.035, 0.08, a.rund); D.cabCrown = l(0.1, 0.22, a.rund); D.wrap = l(0.15, 0.42, a.rund); D.wrapR = l(0.1, 0.3, a.rund);
      D.peakF = l(0.03, 0.1, a.wild * 0.5 + a.rund * 0.5); D.peakR = l(0.04, 0.11, a.wild); D.hoodDrop = l(0.45, 0.22, a.keil);
      D.gap = 0.055; D.kArch = 0.1; D.wC = 0.06; D.sport = 2; D.leanF = l(0.55, 0.85, a.keil); D.leanR = 0.06;
      var ch = o.ch || "";
      if (ch === "keil") { D.noseY = l(0.44, 0.37, a.flach); D.wsLen += 0.12; D.roofLen = l(0.3, 0.14, a.keil); D.ws -= 0.06; D.rTop *= 0.45; D.capR *= 0.5; D.cabK *= 0.55; D.cabCrown *= 0.55; D.wrap *= 0.45; D.wrapR *= 0.5;
        D.taperF = l(0.6, 0.5, a.keil); D.peakF *= 0.6; D.leanF = l(0.85, 1.0, a.wild); D.hoodDrop = 0.12; D.tail = l(0.86, 0.95, a.wild); D.ghR = 0.56; D.ghB = 0.8; D.rwLen += 0.2; D.beltR = D.beltF + l(0.06, 0.12, a.keil); }
      else if (ch === "tropfen") { D.ghR = l(0.5, 0.38, a.rund); D.ghB = 0.72; D.cabCrown = 0.32; D.wrap = 0.52; D.wrapR = 0.45; D.cabK = 0.1; D.roof += 0.04; D.ws = l(-0.08, 0.08, a.kab); D.peakF = l(0.09, 0.15, a.wild); D.peakR = l(0.09, 0.15, a.wild);
        D.waist = l(0.88, 0.84, a.wild); D.noseY = l(0.5, 0.41, a.flach); D.leanF = l(0.6, 0.8, a.keil); D.rwLen += 0.12; D.tail = l(0.8, 0.9, a.keil); D.rTop = l(0.12, 0.2, a.rund); D.capR = l(0.12, 0.2, a.rund); D.beltF -= 0.03; D.beltR = D.beltF + 0.04; }
      else if (ch === "gt") { D.noseY = l(0.64, 0.56, a.flach); D.roof = l(1.25, 1.18, a.flach); D.cowl += 0.04; D.beltF = D.cowl + 0.035; D.beltR = D.beltF + 0.05; D.ws = l(0.08, 0.25, a.kab); D.roofLen = l(0.62, 0.45, a.keil); D.rwLen = l(1.0, 1.25, a.heck);
        D.taperF = l(0.8, 0.72, a.keil); D.leanF = l(0.35, 0.55, a.keil); D.rTop = l(0.13, 0.2, a.rund); D.capR = l(0.12, 0.18, a.rund); D.peakR = l(0.06, 0.1, a.wild); D.peakF = l(0.03, 0.06, a.wild); D.tail = l(0.88, 0.94, a.wild); D.ghB = 0.8; D.ghR = 0.58; }
    } else if (form === "front" || form === "muscle" || form === "gt") {
      var mu = form === "muscle" ? 1 : 0, gt = form === "gt" ? 1 : 0;
      D.L = l(4.15, 4.75, a.lang) + 0.12 * gt + (o.lang ? 0.2 : 0) + 0.1 * mu; D.W = l(1.76, 1.98, a.breit) + 0.03 * gt;
      D.R = l(0.32, 0.35, a.lang); D.Rr = D.R + l(0, 0.02, a.wild); D.tw = l(0.225, 0.27, a.breit); D.twr = D.tw + l(0.01, 0.05, a.wild); D.aspekt = l(0.42, 0.32, a.wild);
      D.wb = l(2.4, 2.8, a.lang) + 0.08 * gt; D.ovF = l(0.82, 0.98, a.lang);
      D.clear = l(0.145, 0.12, a.flach); D.bumpF = l(0.25, 0.18, a.flach); D.bumpR = l(0.37, 0.3, a.flach);
      D.roof = l(1.38, 1.24, a.flach) + 0.04 * mu;
      D.noseY = l(0.74, 0.6, a.keil) + 0.07 * mu; D.cowl = l(0.97, 0.87, a.flach) + 0.03 * mu;
      D.beltF = D.cowl + 0.04 + 0.02 * mu; D.beltR = D.beltF + l(0.0, 0.07, a.keil) + 0.04 * mu;
      D.ws = l(0.7, 1.12, a.kab) + 0.12 * gt + (o.lang ? 0.2 : 0); D.wsLen = l(0.68, 0.86, a.keil * 0.5 + a.flach * 0.5) - 0.08 * mu; D.roofLen = l(0.72, 0.4, a.heck) - 0.08 * gt;
      D.rwLen = l(0.5, 1.15, a.heck); D.rwBase = D.beltR + l(0.02, -0.02, a.heck); D.deck = D.rwBase - 0.01; D.tail = D.deck - l(0.03, 0.08, a.keil);
      D.taperF = l(0.86, 0.72, a.keil) + 0.06 * mu; D.taperR = l(0.9, 0.8, a.keil) + 0.04 * mu; D.waist = l(0.97, 0.92, a.wild);
      D.ghB = l(0.84, 0.8, a.rund); D.ghR = l(0.66, 0.58, a.rund) - 0.03 * mu;
      D.rTop = l(0.06, 0.16, a.rund) * (1 - 0.3 * a.keil) * (1 - 0.45 * mu); D.capR = l(0.06, 0.15, a.rund) * (1 - 0.5 * mu); D.crown = l(0.03, 0.08, a.rund); D.kBlend = l(0.05, 0.09, a.rund);
      D.cabK = l(0.04, 0.08, a.rund); D.cabCrown = l(0.1, 0.18, a.rund); D.wrap = l(0.12, 0.3, a.rund); D.wrapR = l(0.1, 0.25, a.rund);
      D.peakF = l(0.02, 0.08, a.wild * 0.5 + a.rund * 0.5); D.peakR = l(0.03, 0.1, a.wild); D.hoodDrop = l(0.35, 0.2, a.keil);
      D.ridge = mu ? 0.012 : 0.0; D.sport = 1; D.doors = o.vier ? 4 : 2; D.wC = l(0.12, 0.06, a.heck); D.leanF = mu ? 0.12 : l(0.4, 0.65, a.keil); D.leanR = mu ? 0.0 : 0.08;
      if (o.vier) { D.L += 0.4; D.wb += 0.25; D.roofLen += 0.35; D.roof += 0.05; }
    } else if (form === "heck") {
      D.L = l(4.35, 4.6, a.lang); D.W = l(1.82, 1.92, a.breit); D.R = l(0.33, 0.345, a.lang); D.Rr = D.R + 0.025; D.tw = 0.245; D.twr = l(0.29, 0.325, a.wild); D.aspekt = l(0.35, 0.3, a.wild);
      D.wb = l(2.42, 2.48, a.lang); D.ovF = l(0.95, 1.05, a.lang);
      D.clear = 0.12; D.bumpF = 0.2; D.bumpR = 0.32; D.roof = l(1.31, 1.27, a.flach);
      D.noseY = l(0.66, 0.6, a.flach); D.cowl = l(0.9, 0.86, a.flach); D.beltF = D.cowl + 0.04; D.beltR = D.beltF + 0.02;
      D.ws = l(0.45, 0.58, a.kab); D.wsLen = 0.8; D.roofLen = l(0.4, 0.55, a.lang); D.rwLen = l(1.2, 1.45, a.heck);
      D.rwBase = l(0.98, 0.94, a.heck); D.deck = D.rwBase - 0.02; D.tail = l(0.9, 0.86, a.heck);
      D.taperF = 0.84; D.taperR = 0.84; D.waist = l(0.92, 0.87, a.wild);
      D.ghB = 0.8; D.ghR = 0.6; D.rTop = l(0.13, 0.18, a.rund); D.capR = l(0.12, 0.17, a.rund); D.crown = 0.07; D.kBlend = 0.08; D.cabK = 0.07; D.cabCrown = 0.18; D.wrap = 0.28; D.wrapR = 0.22;
      D.peakF = l(0.08, 0.11, a.rund); D.peakR = l(0.05, 0.1, a.wild); D.hoodDrop = 0.5; D.sport = 1; D.wC = 0.08; D.leanF = 0.55; D.leanR = 0.18;
    } else if (form === "luke" || form === "knubbel" || form === "kasten" || form === "kaefer") {
      var kl = o.klein ? 1 : 0, kn = form === "knubbel" || form === "kaefer" ? 1 : 0, ka = form === "kasten" ? 1 : 0, kf = form === "kaefer" ? 1 : 0;
      D.L = kl ? l(3.55, 4.05, a.lang) : l(4.1, 4.45, a.lang); if (o.kurz) D.L -= 0.25; if (kn) D.L -= 0.15; if (kf) D.L = 4.05;
      D.W = kl ? l(1.64, 1.78, a.breit) : l(1.78, 1.85, a.breit);
      D.R = kl ? l(0.28, 0.31, a.lang) : l(0.305, 0.325, a.lang); D.Rr = D.R; D.tw = kl ? l(0.175, 0.2, a.breit) : l(0.2, 0.225, a.breit); D.twr = D.tw; D.aspekt = l(0.55, 0.4, a.wild);
      D.wb = kl ? l(2.3, 2.58, a.lang) : l(2.58, 2.7, a.lang); D.ovF = kl ? l(0.62, 0.8, a.lang) : l(0.82, 0.92, a.lang); if (o.kurz) { D.wb -= 0.1; D.ovF -= 0.08; }
      D.clear = l(0.16, 0.13, a.flach); D.bumpF = 0.28; D.bumpR = 0.38;
      D.roof = l(1.52, 1.4, a.flach) + 0.05 * kn + 0.06 * ka;
      D.noseY = l(0.8, 0.68, a.keil) + 0.05 * ka; D.cowl = l(1.0, 0.93, a.flach); D.beltF = D.cowl + 0.03; D.beltR = D.beltF + l(0.02, 0.08, a.keil) * (1 - ka);
      D.ws = l(0.25, 0.5, a.kab); D.wsLen = l(0.58, 0.74, a.keil) - 0.12 * ka; D.roofLen = l(1.35, 1.0, a.heck) - 0.25 * kn;
      D.rwLen = l(0.12, 0.38, a.heck) * (1 - 0.6 * ka) + 0.18 * kn; D.rwBase = D.beltR + 0.03; D.deck = D.rwBase - 0.01; D.tail = D.rwBase - 0.03;
      D.taperF = l(0.86, 0.78, a.keil) + 0.05 * ka; D.taperR = l(0.9, 0.84, a.keil) + 0.04 * ka; D.waist = 0.975;
      D.ghB = l(0.88, 0.84, a.rund) + 0.02 * ka; D.ghR = l(0.78, 0.7, a.rund) - 0.04 * kn + 0.06 * ka;
      D.rTop = l(0.07, 0.15, a.rund) + 0.07 * kn - 0.03 * ka; D.capR = l(0.07, 0.15, a.rund) + 0.08 * kn - 0.03 * ka; D.crown = l(0.05, 0.1, a.rund) + 0.03 * kn - 0.03 * ka; D.kBlend = 0.08;
      D.cabK = l(0.06, 0.1, a.rund) + 0.05 * kn - 0.03 * ka; D.cabCrown = l(0.12, 0.2, a.rund) + 0.1 * kn - 0.06 * ka; D.wrap = l(0.12, 0.25, a.rund) + 0.1 * kn; D.wrapR = l(0.1, 0.2, a.rund) + 0.1 * kn;
      D.peakF = l(0.0, 0.04, a.wild) + 0.06 * kn; D.peakR = l(0.0, 0.04, a.wild); D.hoodDrop = l(0.4, 0.25, a.keil);
      D.bisHinten = !kf; D.roofDrop = l(0.03, 0.1, a.heck) * (1 - ka) + 0.04 * kn; if (!kf) D.wC = l(0.3, 0.44, r0(a)); D.doors = 4; D.ridge = 0.014 * (1 - kn); if (kf) D.wC = 0.1; D.skirt = 0.2; D.leanF = l(0.3, 0.48, a.keil) * (1 - 0.6 * ka); D.leanR = 0.08 * (1 - ka);
      if (kf) { D.roof = 1.5; D.cowl = 0.98; D.beltF = 1.0; D.beltR = 1.0; D.noseY = 0.72; D.ws = 0.5; D.wsLen = 0.62; D.roofLen = 0.45; D.rwLen = 1.25; D.rwBase = 0.88; D.deck = 0.86; D.tail = 0.6;
        D.peakF = 0.12; D.peakR = 0.1; D.rTop = 0.22; D.capR = 0.22; D.cabCrown = 0.3; D.ghR = 0.6; D.hoodDrop = 0.6; D.taperF = 0.74; D.taperR = 0.78; D.waist = 0.9; D.ridge = 0; }
    } else if (form === "limo" || form === "lux" || form === "kombi") {
      var lx = form === "lux" ? 1 : 0, gr = o.gross ? 1 : 0, kb = form === "kombi" ? 1 : 0;
      D.L = lx ? l(5.05, 5.75, a.lang) : l(4.55, 5.05, a.lang) + 0.15 * gr; if (o.klein) D.L -= 0.4; D.W = lx ? l(1.92, 2.02, a.breit) : l(1.78, 1.9, a.breit) + 0.04 * gr;
      D.R = lx ? l(0.35, 0.38, a.lang) : l(0.32, 0.345, a.lang); D.Rr = D.R; D.tw = l(0.215, 0.255, a.breit); D.twr = D.tw + l(0, 0.02, a.wild); D.aspekt = l(0.48, 0.36, a.wild);
      D.wb = lx ? l(2.95, 3.5, a.lang) : l(2.7, 2.97, a.lang) + 0.1 * gr; D.ovF = l(0.84, 0.98, a.lang); if (o.klein) D.wb -= 0.25;
      D.clear = l(0.155, 0.13, a.flach); D.bumpF = 0.26; D.bumpR = 0.36;
      D.roof = lx ? l(1.62, 1.48, a.flach) : l(1.49, 1.4, a.flach);
      D.noseY = lx ? l(0.94, 0.8, a.keil) : l(0.78, 0.67, a.keil); D.cowl = lx ? l(1.1, 1.02, a.flach) : l(1.01, 0.94, a.flach);
      D.beltF = D.cowl + 0.035; D.beltR = D.beltF + l(0.02, 0.07, a.keil);
      D.ws = lx ? l(0.85, 1.15, a.kab) : l(0.42, 0.66, a.kab); D.wsLen = l(0.62, 0.82, a.keil * 0.5 + a.flach * 0.5) - 0.06 * lx;
      D.roofLen = l(1.25, 0.75, a.heck) + 0.25 * lx; D.rwLen = l(0.45, 1.25, a.heck); D.rwBase = D.beltR + l(0.0, -0.02, a.heck); D.deck = D.rwBase - 0.01; D.tail = D.deck - l(0.03, 0.07, a.keil);
      D.taperF = l(0.85, 0.78, a.keil) + 0.05 * lx; D.taperR = l(0.88, 0.82, a.keil); D.waist = 0.98;
      D.ghB = l(0.87, 0.84, a.rund); D.ghR = l(0.72, 0.66, a.rund);
      D.rTop = l(0.06, 0.14, a.rund) * (1 - 0.3 * lx); D.capR = l(0.06, 0.14, a.rund) * (1 - 0.35 * lx); D.crown = l(0.04, 0.08, a.rund); D.kBlend = 0.08; D.cabK = l(0.05, 0.09, a.rund); D.cabCrown = l(0.1, 0.16, a.rund);
      D.wrap = l(0.1, 0.22, a.rund); D.wrapR = l(0.12, 0.25, a.rund); D.peakF = l(0.0, 0.04, a.wild); D.peakR = l(0.0, 0.05, a.wild); D.hoodDrop = l(0.3, 0.18, a.keil);
      D.doors = 4; D.ridge = 0.014; D.wC = l(0.22, 0.1, a.heck); D.leanF = l(0.25, 0.45, a.keil) * (1 - 0.5 * lx); D.leanR = 0.1;
      if (kb) { D.bisHinten = true; D.rwLen = l(0.18, 0.34, a.heck); D.rwBase = D.beltR + 0.04; D.tail = D.rwBase - 0.04; D.wC = 0.12; D.rails = a.wild < 0.6; D.roofDrop = 0.03; }
    } else if (form === "suv" || form === "suvcoupe" || form === "gelaende") {
      var ge = form === "gelaende" ? 1 : 0, sc = form === "suvcoupe" ? 1 : 0, gs = o.gross ? 1 : 0, ks = o.klein ? 1 : 0, kx = o.kasten ? 1 : 0;
      D.L = ks ? l(4.1, 4.4, a.lang) : gs ? l(4.95, 5.35, a.lang) : l(4.45, 4.9, a.lang); if (ge && !gs) D.L -= 0.2;
      D.W = ks ? l(1.76, 1.84, a.breit) : gs ? l(1.96, 2.05, a.breit) : l(1.84, 1.98, a.breit);
      D.R = ks ? l(0.33, 0.35, a.lang) : l(0.36, 0.41, a.lang); D.Rr = D.R; D.tw = l(0.22, 0.27, a.breit); D.twr = D.tw; D.aspekt = l(0.55, 0.45, a.wild) + 0.08 * ge;
      D.wb = ks ? l(2.55, 2.68, a.lang) : gs ? l(2.95, 3.1, a.lang) : l(2.68, 2.95, a.lang); if (ge && !gs) D.wb -= 0.15; D.ovF = l(0.85, 0.98, a.lang) - 0.14 * ge;
      D.clear = l(0.2, 0.18, a.flach) + 0.08 * ge; D.bumpF = D.clear + 0.13; D.bumpR = D.clear + 0.2;
      D.roof = (ks ? l(1.6, 1.52, a.flach) : gs ? l(1.86, 1.72, a.flach) : l(1.74, 1.62, a.flach)) + 0.1 * ge - 0.07 * sc + 0.05 * kx;
      D.noseY = (ks ? l(0.9, 0.82, a.keil) : l(1.02, 0.9, a.keil)) + 0.1 * ge + 0.05 * kx - 0.05 * sc; D.cowl = (ks ? l(1.14, 1.08, a.flach) : l(1.26, 1.16, a.flach)) + 0.06 * ge - 0.04 * sc;
      D.beltF = D.cowl + 0.03; D.beltR = D.beltF + l(0.0, 0.08, a.keil) * (1 - ge) * (1 - 0.5 * kx);
      D.ws = l(0.22, 0.46, a.kab) + 0.12 * ge; D.wsLen = l(0.6, 0.74, a.keil) * (1 - 0.48 * ge) - 0.08 * kx; D.roofLen = l(1.6, 1.25, a.heck) + 0.3 * gs - 0.55 * sc;
      D.rwLen = l(0.18, 0.4, a.heck) * (1 - 0.7 * ge) * (1 - 0.6 * kx) + 0.75 * sc; D.rwBase = D.beltR + 0.04 - 0.03 * sc; D.deck = D.rwBase - 0.01; D.tail = D.rwBase - 0.04;
      D.taperF = l(0.88, 0.82, a.keil) + 0.06 * ge + 0.04 * kx; D.taperR = l(0.92, 0.86, a.keil) + 0.04 * ge; D.waist = 0.98;
      D.ghB = l(0.9, 0.86, a.rund) + 0.02 * ge; D.ghR = l(0.78, 0.7, a.rund) + 0.08 * ge + 0.04 * kx - 0.04 * sc;
      D.rTop = l(0.06, 0.14, a.rund) * (1 - 0.6 * ge) * (1 - 0.35 * kx); D.capR = l(0.06, 0.13, a.rund) * (1 - 0.5 * ge) * (1 - 0.3 * kx); D.crown = l(0.03, 0.07, a.rund) * (1 - 0.5 * ge); D.kBlend = 0.08 - 0.03 * ge;
      D.cabK = l(0.05, 0.09, a.rund) * (1 - 0.4 * ge); D.cabCrown = l(0.08, 0.14, a.rund) * (1 - 0.6 * ge); D.wrap = l(0.08, 0.2, a.rund) * (1 - 0.8 * ge); D.wrapR = 0.15 * (1 - ge);
      D.peakF = l(0.0, 0.04, a.wild); D.peakR = l(0.0, 0.05, a.wild); D.hoodDrop = l(0.3, 0.15, a.keil) * (1 - 0.5 * ge);
      D.doors = 4; D.ridge = 0.012 * (1 - ge); D.wC = l(0.16, 0.1, a.heck); D.gap = 0.07; D.tumble = 0.04 * (1 - 0.7 * ge);
      D.skirt = D.clear + l(0.14, 0.26, a.wild) * (1 - 0.4 * sc); D.rails = !sc && (kx || a.wild > 0.3); D.suv = 1;
      D.bisHinten = true; D.heckRest = sc ? 0.06 : 0.0; D.roofDrop = sc ? 0.0 : l(0.0, 0.08, a.heck) * (1 - ge) * (1 - 0.6 * kx); D.wC = sc ? 0.12 : ge ? 0.12 : l(0.3, 0.46, r0(a));
      if (sc) { D.rwLen = l(0.85, 1.15, a.heck); D.rwBase = D.beltR + 0.0; D.tail = D.rwBase - 0.06; } D.leanF = l(0.18, 0.35, a.keil) * (1 - 0.7 * ge) * (1 - 0.4 * kx); D.leanR = 0.06;
    } else if (form === "van") {
      var gv = o.gross ? 1 : 0, kv = o.klein ? 1 : 0, kk = o.kasten ? 1 : 0;
      D.L = gv ? l(4.9, 5.15, a.lang) : kv ? l(4.0, 4.3, a.lang) : l(4.3, 4.7, a.lang); D.W = gv ? 1.93 : l(1.76, 1.86, a.breit);
      D.R = gv ? 0.36 : l(0.3, 0.335, a.lang); D.Rr = D.R; D.tw = 0.215; D.twr = 0.215; D.aspekt = 0.52;
      D.wb = gv ? l(3.0, 3.2, a.lang) : kv ? l(2.5, 2.6, a.lang) : l(2.65, 2.85, a.lang); D.ovF = gv ? 0.9 : l(0.72, 0.86, a.lang);
      D.clear = 0.16; D.bumpF = 0.3; D.bumpR = 0.4; D.roof = gv ? l(1.92, 1.85, a.flach) : kk ? l(1.85, 1.78, a.flach) : l(1.72, 1.6, a.flach);
      D.noseY = l(0.92, 0.84, a.keil) + 0.06 * kk; D.cowl = l(1.1, 1.04, a.flach) + 0.04 * kk; D.beltF = D.cowl + 0.02; D.beltR = D.beltF + 0.02;
      D.ws = l(-0.12, 0.1, a.kab) + 0.15 * kk; D.wsLen = l(0.92, 1.1, a.keil) - 0.2 * kk; D.roofLen = 0; D.rwLen = l(0.06, 0.16, a.heck); D.bisHinten = true;
      D.rwBase = D.beltR + 0.03; D.deck = D.rwBase; D.tail = D.rwBase - 0.03;
      D.taperF = 0.9; D.taperR = 0.95 + 0.02 * kk; D.waist = 0.985; D.ghB = 0.9; D.ghR = 0.8 + 0.06 * kk;
      D.rTop = l(0.1, 0.18, a.rund) * (1 - 0.4 * kk); D.capR = l(0.1, 0.16, a.rund) * (1 - 0.3 * kk); D.crown = 0.05; D.kBlend = 0.08; D.cabK = l(0.06, 0.1, a.rund); D.cabCrown = 0.1; D.wrap = 0.18; D.wrapR = 0.1;
      D.peakF = 0; D.peakR = 0; D.hoodDrop = 0.35; D.doors = 4; D.wC = 0.14; D.ridge = 0.012; D.rails = !!gv; D.leanF = 0.32 * (1 - 0.6 * kk); D.leanR = 0.04; D.roofDrop = 0.02;
    } else if (form === "pickup" || form === "cyber") {
      D.L = l(5.2, 5.9, a.lang); D.W = l(1.86, 2.05, a.breit); D.R = l(0.38, 0.42, a.wild); D.Rr = D.R; D.tw = l(0.24, 0.28, a.breit); D.twr = D.tw; D.aspekt = 0.55;
      D.wb = l(3.1, 3.7, a.lang); D.ovF = l(0.88, 1.0, a.lang); D.clear = l(0.24, 0.28, a.wild); D.bumpF = D.clear + 0.12; D.bumpR = D.clear + 0.22;
      D.roof = l(1.82, 1.95, a.wild); D.noseY = l(1.08, 1.2, a.wild); D.cowl = l(1.22, 1.3, a.wild); D.beltF = D.cowl + 0.04; D.beltR = D.beltF + 0.02;
      D.ws = l(0.75, 0.95, a.kab); D.wsLen = l(0.48, 0.6, a.keil); D.roofLen = l(1.15, 1.45, a.lang); D.rwLen = 0.06; D.rwBase = D.beltR + 0.02; D.deck = D.beltR; D.tail = D.beltR - 0.02;
      D.taperF = 0.95; D.taperR = 0.97; D.waist = 0.99; D.ghB = 0.9; D.ghR = 0.82;
      D.rTop = l(0.05, 0.1, a.rund); D.capR = l(0.05, 0.1, a.rund); D.crown = 0.02; D.kBlend = 0.05; D.cabK = 0.05; D.cabCrown = 0.04; D.wrap = 0.05; D.wrapR = 0.02;
      D.peakF = 0; D.peakR = 0; D.hoodDrop = 0.12; D.doors = 4; D.wC = 0.1; D.gap = 0.08; D.tumble = 0.02; D.skirt = D.clear + 0.1; D.bett = true; D.suv = 1; D.leanF = 0.08; D.leanR = 0.0;
      if (form === "cyber") { D.L = 5.68; D.W = 2.03; D.R = 0.4; D.Rr = 0.4; D.wb = 3.6; D.ovF = 0.95; D.roof = 1.88; D.noseY = 1.02; D.cowl = 1.2; D.beltF = 1.24; D.beltR = 1.3; D.ws = 0.9; D.wsLen = 1.1;
        D.roofLen = 0.08; D.rwLen = 2.0; D.rwBase = 1.32; D.deck = 1.32; D.tail = 1.3; D.rTop = 0.045; D.capR = 0.05; D.crown = 0; D.cabK = 0.03; D.cabCrown = 0; D.kBlend = 0.03; D.tumble = 0.06; D.bett = false; D.cyber = true; D.taperF = 0.95; D.taperR = 0.97; D.ghB = 0.94; D.ghR = 0.72; D.wC = 0.12; D.leanF = 0.2; }
    }
    return D;
  }

  // Maße → Formfeld-Parameter (Kurven, Kabine, Türen, Haube ...)
  function ausMassen(D) {
    var L = D.L, W = D.W, hl = L / 2, hw = W / 2, xf = hl - D.ovF, xr = xf - D.wb;
    if (xr < -hl + D.Rr + 0.42) xr = -hl + D.Rr + 0.42;
    var roof = D.roof, beltF = D.beltF, beltR = D.beltR, cowl = min(D.cowl, beltF - 0.005);
    var wsX = xf - D.ws, wtX = wsX - D.wsLen, reX, rbX, offen = D.offen | 0;
    if (wsX > hl - 0.45) wsX = hl - 0.45;
    if (offen) { roof = beltF + (offen === 2 ? 0.08 : 0.3); wtX = wsX - (offen === 2 ? 0.12 : 0.42); reX = wtX - 0.03; rbX = reX - 0.08; }
    else if (D.bisHinten) { rbX = -hl + 0.08 + (D.heckRest || 0); reX = rbX + D.rwLen; if (reX > wtX - 0.3) reX = wtX - 0.3; }
    else { reX = wtX - D.roofLen; rbX = reX - D.rwLen; }
    if (rbX < -hl + 0.1) { rbX = -hl + 0.1; if (reX < rbX + 0.06) reX = rbX + 0.06; }
    if (!offen && roof - max(beltF, beltR) < 0.22) beltR = min(beltR, roof - 0.22);
    var rwBase = min(D.rwBase, roof - 0.12), deck = min(D.deck, rwBase + 0.02), tail = min(D.tail, deck + 0.02);
    if (offen) { rwBase = beltR; deck = beltR; tail = min(D.tail, beltR); }
    // Oberkante der Karosserie (Haube, Gürtellinie, Heckdeckel)
    var top = [[-hl, tail]], xd = -hl + min(0.14, max(0.05, (rbX + hl) * 0.45));
    var bAt = function (x) { return beltF + (beltR - beltF) * clamp((wsX - x) / max(0.3, wsX - rbX), 0, 1); };
    top.push([xd, tail + (deck - tail) * 0.85]);
    if (rbX - xd > 0.3) top.push([(xd + rbX) / 2, deck]);
    if (rbX - xd > 0.1) top.push([rbX, offen ? beltR : rwBase]);
    if (wsX - rbX > 0.7) { var xm = (rbX + wsX) / 2; top.push([xm, bAt(xm) - 0.004]); }
    top.push([wsX, cowl]);
    if (hl - wsX > 0.55) top.push([wsX + (hl - wsX) * 0.5, cowl + (D.noseY - cowl) * D.hoodDrop]);
    top.push([hl - min(0.12, (hl - wsX) * 0.2), D.noseY + 0.025]);
    top.push([hl, D.noseY]);
    if (D.cyber) top = [[-hl, 1.3], [-hl + 0.05, 1.32], [-0.35, 1.32], [wsX, 1.2], [hl - 0.1, 1.04], [hl, 1.0]];
    var bot = [[-hl, D.bumpR], [-hl + 0.3, D.clear + (D.bumpR - D.clear) * 0.3], [xr, D.clear], [xf, D.clear], [hl - 0.28, D.clear + (D.bumpF - D.clear) * 0.35], [hl, D.bumpF]];
    var plan = [[-hl, D.taperR], [-hl + 0.16, D.taperR + (1 - D.taperR) * 0.5], [-hl + 0.4, D.taperR + (1 - D.taperR) * 0.86], [xr, 1], [(xr + xf) / 2, D.waist], [xf, 0.985], [hl - 0.42, D.taperF + (0.985 - D.taperF) * 0.85], [hl - 0.16, D.taperF + (0.985 - D.taperF) * 0.48], [hl, D.taperF]];
    var byS = (beltR - beltF) / min(-0.3, rbX - wsX);
    var rDrop = offen ? 0 : (D.roofDrop || 0), rSl = rDrop / max(0.4, wtX - reX);
    var cb = offen === 2 ? null : cab({ k: D.cabK, wBase: 0.04, wx0: wsX, wy0: cowl, wx1: wtX, wy1: roof, rx1: reX, ry1: roof - rDrop, roofSl: rSl, rx0: rbX, ry0: offen ? beltR : rwBase, by: beltF, byS: offen ? 0 : byS,
      hwB: D.ghB * hw, hwR: D.ghR * hw, roof: roof, crown: D.cabCrown, wrap: D.wrap, wrapR: D.wrapR, wA: D.wA, wC: offen ? 0.02 : D.wC, wRoof: offen ? 0.03 : D.wRoof });
    if (D.cyber) { cb.ry1 = roof; cb.rx1 = -0.32; cb.rx0 = -hl + 0.06; cb.ry0 = 1.34; cb.wx1 = -0.3; cb.ohneHeck = true; cb.wRoof = 0.09; }
    // Türen
    var dy0 = D.clear + 0.1, dy1 = beltF + 0.01, dF = xf - D.R - D.gap - 0.07, door, door2 = null, bx;
    if ((D.tueren || D.doors) >= 4) {
      var dR = xr + D.Rr + D.gap + 0.05, sp = dF - (dF - dR) * 0.52;
      door = { x0: sp + 0.02, x1: dF, y0: dy0, y1: dy1, r: 0.06 }; door2 = { x0: dR, x1: sp - 0.02, y0: dy0, y1: dy1, r: 0.06 }; bx = sp;
    } else {
      var dl = min(1.3, max(0.9, (dF - (xr + D.Rr + D.gap + 0.2)) * 0.82));
      door = { x0: dF - dl, x1: dF, y0: dy0, y1: dy1, r: 0.07 };
    }
    if (cb && bx !== undefined && !offen) { cb.bx = bx; cb.bw = 0.045; }
    var P = typ({ fix: true, aspekt: D.aspekt, gap: D.gap, rTop: D.rTop, rBot: D.rBot, capR: D.capR, kBlend: D.kBlend, crown: D.crown, tumble: D.tumble, kArch: D.kArch, ridge: D.ridge, skirt: D.skirt,
      L: L, W: W, H: max(roof, D.noseY, beltR) + 0.14, lean: [D.leanF || 0, D.leanR || 0, D.bumpF, D.bumpR], R: D.R, Rr: D.Rr, tw: D.tw, twr: D.twr, xf: xf, xr: xr, top: top, bot: bot, plan: plan, cab: cb, fenders: [], intakes: [],
      door: door, door2: door2, hood: { x0: wsX + 0.07, x1: hl - 0.1, hz: hw * D.taperF * 0.82, r: 0.08 },
      mirror: offen === 2 ? null : { x: wsX - 0.1, y: beltF + 0.07, yw: min(cowl, beltF) - 0.07, z: 0 }, wingX: -hl + 0.34, peak: [D.peakF, D.peakR], rails: !!D.rails });
    P._m = { hl: hl, hw: hw, xf: xf, xr: xr, wsX: wsX, wtX: wtX, reX: reX, rbX: rbX, roof: roof, beltF: beltF, beltR: beltR, cowl: cowl, noseY: D.noseY, tail: tail, deck: deck, rwBase: rwBase,
      clear: D.clear, bumpF: D.bumpF, bumpR: D.bumpR, taperF: D.taperF, taperR: D.taperR, sport: D.sport | 0, suv: D.suv | 0, offen: offen };
    if (offen) { // Cockpit ausschneiden (zwei Sitze hinter der Scheibe)
      var cx1 = wsX - 0.12, cx0 = cx1 - 1.05, ch = beltF - 0.4;
      P.offen = { xc: (cx0 + cx1) / 2, hx: (cx1 - cx0) / 2, yc: ch + 0.5, hy: 0.5, hz: hw * 0.74, r: 0.1, rand: beltF };
    }
    if (D.bett) { var bx1 = rbX - 0.1, bx0 = -hl + 0.12; P.bett = { xc: (bx0 + bx1) / 2, hx: (bx1 - bx0) / 2, yc: beltR - 0.4 + 0.5, hy: 0.5, hz: hw - 0.07, rand: beltR }; }
    return P;
  }

  // Lampen, Grill, Einlässe und Extras setzen
  function detailsSetzen(P, D, S, X, r) {
    var m = P._m, hl = m.hl, hw = m.hw, sp = m.sport, j = function (v, f) { return v * (1 + (r() - 0.5) * f); };
    var lf = S.lf, hx = hw * m.taperF * j(lf[1], 0.2), hy = j(lf[2], 0.2), cz = hw * m.taperF * (lf[4] || 0.62), cy;
    if (lf[0] === 2 || lf[0] === 3) { hy = min(hy, 0.1); }
    if (cz + hx > hw * m.taperF * 0.97) cz = hw * m.taperF * 0.97 - hx;
    if (lf[0] === 2) cz = min(cz, hw * m.taperF - hy - 0.06);
    cy = sp >= 2 ? m.noseY + 0.02 + (lf[5] || 0) : m.noseY - hy - 0.035 + (lf[5] || 0);
    if (sp === 1) cy = m.noseY - hy * 0.3;
    P.lampF = { cz: cz, cy: cy, hx: hx, hy: hy, rot: lf[3] || 0, r: min(hx, hy) * 0.7 };
    var rl = S.rl, rhx = hw * m.taperR * j(rl[1], 0.2), rhy = j(rl[2], 0.2), rcz = hw * m.taperR * (rl[4] || 0.64);
    if (rcz + rhx > hw * m.taperR * 0.98) rcz = hw * m.taperR * 0.98 - rhx;
    var rcy = m.tail - rhy - 0.04; if (rl[0] === 5) rcy = m.tail - rhy - 0.05; if (m.offen) rcy = m.tail - rhy - 0.05;
    if (D.cyber) rcy = 1.26;
    P.lampR = { cz: rcz, cy: rcy, hx: rhx, hy: rhy, rot: rl[3] || 0, r: min(rhx, rhy) * 0.6 };
    // Grill
    var g = S.gr, gs = g[0] | 0;
    if (gs > 0) {
      var ghx = hw * j(g[1], 0.15), ghy = j(g[2], 0.15), gcy;
      if (gs === 2 || gs === 6) gcy = m.noseY - ghy - 0.03 + (g[3] || 0);
      else if (gs === 4) gcy = m.bumpF + ghy + 0.05 + (g[3] || 0);
      else gcy = (m.bumpF + m.noseY) / 2 + (g[3] || 0);
      if (sp >= 2 && gs !== 4) gcy = m.bumpF + ghy + 0.04;
      gcy = clamp(gcy, m.bumpF + ghy + 0.02, m.noseY - ghy - 0.01 + (sp ? 0.05 : 0));
      P.grill = { cy: gcy, hx: ghx, hy: ghy };
    }
    // Einlässe vorne: Mitte unten, Ecken (Sportwagen)
    var fi = S.fi | 0, by0 = m.bumpF;
    if (sp >= 2 || fi) {
      if (fi !== 2) P.intakes.push({ t: "f", cy: by0 + 0.075, hx: hw * 0.34, hy: 0.045, hz: 0.12, r: 0.035, tiefe: 0.06 });
      if (fi >= 2 || sp >= 2) { var ch2 = hw * j(0.15, 0.3) * (1 + 0.45 * (X.wild || 0)); P.intakes.push({ t: "f", cy: by0 + 0.1 + 0.03 * (X.wild || 0), cz: min(hw * m.taperF * 0.66, hw * m.taperF * 0.92 - ch2), hx: ch2, hy: j(0.065, 0.25) + 0.03 * (X.wild || 0), hz: 0.12, r: 0.045, tiefe: 0.07 }); }
    } else {
      var ui = hw * j(0.4, 0.2), uh = m.suv ? 0.075 : 0.055;
      P.intakes.push({ t: "f", cy: by0 + 0.06 + uh, hx: ui, hy: uh, hz: 0.1, r: 0.03, tiefe: 0.045 });
      if (r() < 0.75) P.intakes.push({ t: "f", cy: by0 + 0.08 + uh * 0.6, cz: min(hw * m.taperF * 0.78, ui + 0.16), hx: 0.075, hy: 0.04, hz: 0.1, r: 0.03, tiefe: 0.035 });
      P.frontDark = by0 + 0.04;
    }
    // Seitliche Lufteinlässe (Mittelmotor)
    if (sp >= 2) {
      var sw = X.wild || 0.5, six = m.xr + P.Rr + P.gap + 0.12 + j(0.22, 0.3) * (0.7 + 0.6 * sw);
      P.intakes.push({ t: "s", cx: six, cy: m.beltR - 0.2 - 0.04 * sw, hx: j(0.14, 0.2) + 0.12 * sw, hy: j(0.09, 0.2) + 0.06 * sw, hz: 0.12, r: 0.04, sh: 0.25 + 0.6 * (X.keil || 0) });
    }
    P.rearDark = m.bumpR + (sp ? 0.12 : 0.06);
    if (m.suv) P.frontDark = max(P.frontDark || 0, by0 + 0.08);
    // Extras
    if (X.fl) P.fluegel = X.fl;
    if (X.finne) P.fin = { x0: m.reX + 0.1, x1: -hl + 0.3, y0: m.roof - 0.02, y1: m.roof - 0.02 + (m.deck - m.roof) * 0.25, th: 0.012, yb: m.beltR - 0.05 };
    if (X.hutze) P.scoop = { cx: m.wtX - 0.25, cy: m.roof + 0.06, hx: 0.28, hy: 0.1, hz: 0.13, r: 0.06 };
    if (X.dom) P.dom = { x: (m.wsX + hl) / 2 - 0.05, h: X.dom, rx: (hl - m.wsX) * 0.42, ry: 0.12, rz: hw * 0.3 };
    if (X.entluefter || (sp && (X.wild || 0) > 0.55)) P.vent = { cx: m.wsX + (hl - m.wsX) * 0.42, cz: hw * 0.36, hx: 0.15, hz: 0.05, rot: -0.3, r: 0.02 };
    if (X.lamellen) P.vent2 = { cx: (m.rbX + m.reX) / 2 - 0.05, cz: 0.0, hx: max(0.2, (m.reX - m.rbX) * 0.32), hz: hw * 0.36, rot: 0, r: 0.03 };
    if (m.offen === 1) P.hoecker = { x: m.wsX - 1.25, y: m.beltR - 0.02, z: hw * 0.38, rx: 0.42, ry: 0.13, rz: 0.15 };
    var sd = null;
    if (X.kiemen) sd = { s: 1, a: m.xr + P.Rr + P.gap + 0.05, b: m.xr + P.Rr + P.gap + 0.85, c: m.clear + 0.22, d: m.beltR - 0.08, e: 0.05, f: 0 };
    else if (X.bullaugen) { var nb = X.bullaugen | 0; sd = { s: 2, a: nb > 3 ? m.xr + P.Rr + P.gap + 0.12 : m.xf - P.R - P.gap - 0.05 - 0.3, b: nb > 3 ? m.beltR - 0.2 : m.beltF - 0.1, c: nb > 3 ? 0.15 : 0.13, d: nb > 3 ? 0.055 : 0.045, e: nb > 3 ? 4 : 3, f: nb > 3 ? 1 : 0.45 }; if (nb > 3) P.intakes = P.intakes.filter(function (q) { return q.t !== "s"; }); }
    else if (X.cline) sd = { s: 3, a: m.xr + P.Rr + P.gap + 0.55, b: (m.clear + m.beltR) / 2 + 0.02, c: 0.62, d: (m.beltR - m.clear) * 0.5, e: X.cline > 1 ? 1 : 0, f: 0 };
    S.seite = sd;
    if (X.dach) { S.dach = 1; S.dachY = m.roof - 0.045; }
    P.ersatzrad = !!X.ersatzrad;
    P.auspuff0 = X.au || S.au || (sp >= 2 ? "zwei" : m.suv ? "zwei" : "eins");
    P.stil = { lf: lf[0], lr: rl[0], gr: gs, seite: S.seite, dach: S.dach, dachY: S.dachY, chromGrill: S.chromGrill };
    P.serie = SERIEN[S.fe != null ? S.fe : 0];
    P.sport = sp; P.suv = m.suv; P.nogriff = sp >= 2;
  }

  var ENTWURF_CACHE = {};
  function entwurf(name, klasse) {
    var key = normName(name) + "|" + (klasse || "");
    if (ENTWURF_CACHE[key]) return ENTWURF_CACHE[key];
    var n = normName(name), mk = null, i;
    for (i = 0; i < MARKEN_LISTE.length; i++) { var b = normName(MARKEN_LISTE[i]); if (n.indexOf(b + " ") === 0 || n === b) { mk = MARKEN_LISTE[i]; break; } }
    var M = MARKE[mk] || {}, O = MODELL[n] || {}, r = zufall(n || "auto"), K = KLASSE_FORM[klasse] || KLASSE_FORM.Mittelklasse;
    if (O.typ && TYPEN[O.typ]) { ENTWURF_CACHE[key] = { P: TYPEN[O.typ], id: "typ:" + O.typ }; return ENTWURF_CACHE[key]; }
    var form = O.f || K[0], o = {}, A = {}, k;
    for (k in K[1]) o[k] = K[1][k]; if (M.ch) o.ch = M.ch; for (k in (O.o || {})) o[k] = O.o[k];
    for (k in K[2]) {
      var basis = K[2][k] + ((k === "rund" && M.rund != null) ? (M.rund - 0.5) * 0.8 : 0) + ((k === "keil" && M.keil != null) ? (M.keil - 0.5) * 0.8 : 0) + ((k === "wild" && M.wild) ? M.wild : 0);
      A[k] = O.a && O.a[k] != null ? clamp(O.a[k] + (r() - 0.5) * 0.08, 0, 1) : clamp(basis + (r() - 0.5) * 0.42, 0, 1);
    }
    var D = formMasse(form, A, o), X = {}, xs = O.x || {};
    D.capR = max(D.capR, 0.045); D.rTop = max(D.rTop, 0.035); D.cabK = max(D.cabK, 0.03);
    for (k in xs) X[k] = xs[k];
    if (X.offen) D.offen = X.offen;
    if (X.tueren) D.tueren = X.tueren;
    if (X.kombi) { D.bisHinten = true; D.rwLen = 0.22; D.rwBase = D.beltR + 0.04; D.tail = D.rwBase - 0.04; }
    // Kleine Unterschiede auch bei sonst gleichen Modellen
    D.L *= 1 + (r() - 0.5) * 0.03; D.roof += (r() - 0.5) * 0.03; D.noseY += (r() - 0.5) * 0.03;
    var P = ausMassen(D);
    // Stil: Marke, dann Modell
    var S = { lf: (M.lf || [0, 0.26, 0.045, -0.1, 0.62]).slice(), rl: (M.rl || [0, 0.22, 0.05, 0, 0.64]).slice(), gr: (M.gr || [1, 0.4, 0.08, 0]).slice(), fi: M.fi, au: M.au, chromGrill: M.chromGrill };
    var fe = M.fe || [0, 1, 2]; S.fe = fe[(r() * fe.length) | 0];
    if (O.s) { for (k in O.s) S[k] = Array.isArray(O.s[k]) ? O.s[k].slice() : O.s[k]; }
    if (M.dach && form !== "suv" && form !== "gelaende" && !X.dach && r() < 0.6) X.dach = 1;
    if (M.seite === "bullaugen" && !X.bullaugen) X.bullaugen = 3;
    X.wild = A.wild; X.keil = A.keil;
    if (P._m.sport >= 2 && !X.fl && A.wild > 0.85 && r() < 0.4) X.fl = 1;
    detailsSetzen(P, D, S, X, r);
    ENTWURF_CACHE[key] = { P: P, id: n + "|" + form };
    return ENTWURF_CACHE[key];
  }

  /* ---------- Das Formfeld ---------- */
  function feldBauen(P) {
    var hl = P.L / 2, hwM = P.W / 2, X0 = -hl - 0.5, X1 = hl + 0.5, cb = P.cab, i;
    var yTop = lut(P.top, X0, X1), yBot = lut(P.bot, X0, X1);
    var hwBase = lut(P.plan.map(function (q) { return [q[0], q[1] * hwM]; }), X0, X1);
    var wide = P.wide ? P.wideD : 0;
    function hwf(x) { if (!wide) return hwBase(x); var a = (x - P.xf) / 0.75, b = (x - P.xr) / 0.85; return hwBase(x) + wide * Math.max(Math.exp(-a * a), Math.exp(-b * b)); }
    var rTop = P.rTop, rBot = P.rBot, crown = P.crown, tumble = P.tumble, capR = P.capR, kArch = P.kArch, ridge = P.ridge || 0;
    var fen = P.fenders || [], nf = fen.length, ins = P.intakes || [], ni = ins.length, pk = P.peak && (P.peak[0] || P.peak[1]) ? P.peak : null;
    var OF = P.offen, BT = P.bett, DM = P.dom, HK = P.hoecker, lean = P.lean || null;
    var lcF = lean ? Math.cos(lean[0]) : 1, lsF = lean ? Math.sin(lean[0]) : 0, lcR = lean ? Math.cos(lean[1]) : 1, lsR = lean ? Math.sin(lean[1]) : 0, lyF = lean ? lean[2] : 0, lyR = lean ? lean[3] : 0;
    // Räder
    var wheels = [{ x: P.xf, R: P.R, tw: P.tw }, { x: P.xr, R: P.Rr, tw: P.twr }];
    wheels.forEach(function (w) { w.hw = hwf(w.x); w.zc = w.hw - P.inset - w.tw / 2; w.zin = w.zc - w.tw / 2 - 0.035; w.Ra = w.R + P.gap; });
    // Kabinenebenen
    var nFx, nFy, nRx, nRy, sl, sn;
    if (cb) {
      var dxF = cb.wx1 - cb.wx0, dyF = cb.wy1 - cb.wy0, lF = sqrt(dxF * dxF + dyF * dyF); nFx = dyF / lF; nFy = -dxF / lF;
      var dxR = cb.rx0 - cb.rx1, dyR = cb.ry0 - cb.ry1, lR = sqrt(dxR * dxR + dyR * dyR); nRx = dyR / lR; nRy = -dxR / lR;
      sl = (cb.hwB - cb.hwR) / (cb.roof - cb.by); sn = 1 / sqrt(1 + sl * sl);
    }
    function f(x, y, z) {
      var az = z < 0 ? -z : z, t = yTop(x), b = yBot(x), hw = hwf(x);
      var hh = (t - b) * 0.5; if (hh < 0.03) hh = 0.03;
      var yc = (t + b) * 0.5, k = clamp((y - b) / (2 * hh), 0, 1), hwy = hw - tumble * k;
      if (ridge) { var rq = (y - (b + 0.58 * (t - b))) / 0.04, rwx = clamp((x - (P.xr + 0.3)) / 0.25, 0, 1) * clamp(((P.xf - 0.3) - x) / 0.25, 0, 1); hwy += ridge * rwx * Math.exp(-rq * rq); }
      var top = y > yc, yy = top ? y + crown * az * az : y, r = top ? rTop : rBot, rm = hh * 0.92;
      if (top && pk) { var sk = sstep(0.34, 0.86, az / hw); if (sk > 0) { var pa = (x - P.xf) / (P.R * 1.6), pb = (x - P.xr) / (P.Rr * 1.7); yy -= sk * (pk[0] * Math.exp(-pa * pa) + pk[1] * Math.exp(-pb * pb)); } }
      if (r > rm) r = rm; if (r > hwy * 0.6) r = hwy * 0.6;
      var qx = az - (hwy - r), qy = (yy > yc ? yy - yc : yc - yy) - (hh - r), ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, mq = qx > qy ? qx : qy;
      var d = sqrt(ox * ox + oy * oy) + (mq < 0 ? mq : 0) - r;
      if (lean) d = smax(d, max((x - hl) * lcF + (y - lyF) * lsF, (-x - hl) * lcR + (y - lyR) * lsR), capR);
      else d = smax(d, (x < 0 ? -x : x) - hl, capR);
      for (i = 0; i < nf; i++) { var F = fen[i], zc = hwf(F[0]) - F[5]; d = smin(d, ell(x - F[0], y - F[1], az - zc, F[2], F[3], F[4]), 0.17); }
      if (cb) {
        var dF = nFx * (x - cb.wx0) + nFy * (y - cb.wy0) + cb.wrap * az * az;
        var dR = nRx * (x - cb.rx0) + nRy * (y - cb.ry0) + cb.wrapR * az * az;
        var byx = cb.by + (cb.byS || 0) * (x - cb.wx0), dRoof = y + cb.crown * az * az - (cb.roof - (cb.roofSl || 0) * max(0, cb.wx1 - x)), dBase = (byx - 0.05) - y, dS = (az - (cb.hwB - sl * (y - byx))) * sn;
        var dc = smax(smax(smax(dF, dR, cb.k), smax(dRoof, dBase, cb.k), cb.k), dS, cb.k);
        d = smin(d, dc, P.kBlend);
      }
      for (i = 0; i < ni; i++) {
        var I = ins[i], c;
        if (I.t === "s") c = box3(x - I.cx - (I.sh || 0) * (y - I.cy), y - I.cy, az - hwf(I.cx), I.hx, I.hy, I.hz, I.r);
        else if (I.t === "t") { var cr = Math.cos(I.rot || 0), sr = Math.sin(I.rot || 0), tx = x - I.cx, tz = az - I.cz; c = box3(cr * tx + sr * tz, y - I.cy, -sr * tx + cr * tz, I.hx, I.hy, I.hz, I.r); }
        else if (I.t === "f") c = box3(x - hl + (I.dx || 0), y - I.cy, az - (I.cz || 0), I.hz, I.hy, I.hx, I.r);
        else c = box3(x + hl - (I.dx || 0), y - I.cy, az - (I.cz || 0), I.hz, I.hy, I.hx, I.r);
        d = smax(d, -c, 0.03);
      }
      if (DM) { var dmy = yTop(DM.x) + DM.h - DM.ry; d = smin(d, ell(x - DM.x, y - dmy, az, DM.rx, DM.ry, DM.rz), 0.07); }
      if (HK) d = smin(d, ell(x - HK.x, y - HK.y, az - HK.z, HK.rx, HK.ry, HK.rz), 0.09);
      if (OF) d = smax(d, -box3(x - OF.xc, y - OF.yc, az, OF.hx, OF.hy, OF.hz, OF.r), 0.03);
      if (BT) d = smax(d, -box3(x - BT.xc, y - BT.yc, az, BT.hx, BT.hy, BT.hz, 0.03), 0.02);
      if (P.scoop) { var Sc = P.scoop; d = smin(d, box3(x - Sc.cx, y - Sc.cy, az, Sc.hx, Sc.hy, Sc.hz, Sc.r), 0.05); d = smax(d, -box3(x - (Sc.cx + Sc.hx), y - (Sc.cy - Sc.hy * 0.05), az, 0.07, Sc.hy * 0.6, Sc.hz * 0.74, 0.02), 0.012); }
      if (P.fin) { var Fi = P.fin, yf = Fi.y0 + (Fi.y1 - Fi.y0) * (x - Fi.x0) / (Fi.x1 - Fi.x0), df = smax(smax(az - Fi.th, y - yf, 0.012), smax(Fi.x0 - x, x - Fi.x1, 0.02), 0.01); df = smax(df, Fi.yb - y, 0.01); d = smin(d, df, 0.035); }
      for (i = 0; i < 2; i++) { var W = wheels[i], dx = x - W.x, dy = y - W.R, dcyl = sqrt(dx * dx + dy * dy) - W.Ra, din = W.zin - az; d = smax(d, -(dcyl > din ? dcyl : din), kArch); }
      return d;
    }

    // Masken (Fenster, dunkle Teile, Lichter, Fugen). o[0..7]
    var door = P.door, door2 = P.door2, hood = P.hood, lf = P.lampF, lr = P.lampR, gr = P.grill;
    function masken(x, y, z, o) {
      var az = z < 0 ? -z : z, g = -1, dk = P.skirt - y, j;
      if (cb) {
        var dF = nFx * (x - cb.wx0) + nFy * (y - cb.wy0) + cb.wrap * az * az;
        var dR = nRx * (x - cb.rx0) + nRy * (y - cb.ry0) + cb.wrapR * az * az;
        var byx = cb.by + (cb.byS || 0) * (x - cb.wx0), dRoof = y + cb.crown * az * az - (cb.roof - (cb.roofSl || 0) * max(0, cb.wx1 - x)), dBase = (byx - 0.05) - y, dS = (az - (cb.hwB - sl * (y - byx))) * sn;
        // Fensterflächen: Seite, Frontscheibe, Heckscheibe. Jede ist nur nahe ihrer Ebene aktiv und hält Abstand zu den anderen (Säulen, Dach, Fensterlinie).
        var dFs = dF - cb.wrap * az * az * 0.8, dRs = dR - cb.wrapR * az * az * 0.8;
        var gS = min(0.045 + dS, min(min(-dFs - cb.wA, -dRs - cb.wC), min(-dRoof - cb.wRoof, -dBase - cb.wBase)));
        if (cb.bx !== undefined) gS = min(gS, abs(x - cb.bx) - cb.bw);
        var gF = min(0.045 + dF, min(min(-dS - cb.wA, -dRoof - cb.wRoof), -dBase - cb.wBase));
        var gR = min(0.045 + dR, min(min(-dS - cb.wA, -dRoof - cb.wRoof), -dBase - cb.wBase));
        if (cb.ohneHeck) gR = -1;
        g = max(gS, max(gF, gR));
      }
      for (j = 0; j < 2; j++) { var W = wheels[j], dx = x - W.x, dy = y - W.R, r = sqrt(dx * dx + dy * dy); dk = max(dk, min(0.014 - (r - W.Ra), az - (W.zin - 0.03))); }
      for (j = 0; j < ni; j++) {
        var I = ins[j];
        if (I.t === "s") dk = max(dk, min(rr(x - I.cx - (I.sh || 0) * (y - I.cy), y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), az - (hwf(I.cx) - 0.3)));
        else if (I.t === "t") { var cr2 = Math.cos(I.rot || 0), sr2 = Math.sin(I.rot || 0), tx2 = x - I.cx, tz2 = az - I.cz; dk = max(dk, min(rr(cr2 * tx2 + sr2 * tz2, -sr2 * tx2 + cr2 * tz2, I.hx + 0.004, I.hz + 0.004, I.r), y - (I.cy - 0.1))); }
        else if (I.t === "f") dk = max(dk, min(rr(az - (I.cz || 0), y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), x - (hl - 0.7)));
        else dk = max(dk, min(rr(az - (I.cz || 0), y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), -x - (hl - 0.7)));
      }
      if (gr) dk = max(dk, min(rr(az, y - gr.cy, gr.hx, gr.hy, 0.04), x - (hl - 0.7)));
      if (P.rearDark) dk = max(dk, min(P.rearDark - y, -x - (hl - 0.42)));
      if (OF) dk = max(dk, min(rr(x - OF.xc, az, OF.hx - 0.004, OF.hz - 0.004, OF.r), OF.rand - 0.012 - y));
      if (BT) dk = max(dk, min(rr(x - BT.xc, az, BT.hx - 0.004, BT.hz - 0.004, 0.03), BT.rand - 0.012 - y));
      if (P.frontDark) dk = max(dk, min(P.frontDark - y, x - (hl - 0.4)));
      if (P.scoop) { var Sc2 = P.scoop; dk = max(dk, min(rr(az, y - (Sc2.cy - Sc2.hy * 0.05), Sc2.hz * 0.74, Sc2.hy * 0.6, 0.02), x - (Sc2.cx + Sc2.hx - 0.09))); }
      var ds = door ? rr(x - (door.x0 + door.x1) / 2, y - (door.y0 + door.y1) / 2, (door.x1 - door.x0) / 2, (door.y1 - door.y0) / 2, door.r) : 1;
      var dh = hood ? rr(x - (hood.x0 + hood.x1) / 2, az, (hood.x1 - hood.x0) / 2, hood.hz, hood.r) : 1;
      var lens = -1, led = -1, lensR = -1, netzM = -1;
      for (j = 0; j < ni; j++) {
        var I2 = ins[j], e2;
        if (I2.t === "s") e2 = min(rr(x - I2.cx - (I2.sh || 0) * (y - I2.cy), y - I2.cy, I2.hx - 0.015, I2.hy - 0.015, I2.r), az - (hwf(I2.cx) - 0.3));
        else if (I2.t === "f") e2 = min(rr(az - (I2.cz || 0), y - I2.cy, I2.hx - 0.012, I2.hy - 0.012, I2.r), x - (hl - 0.7));
        else if (I2.t === "r") e2 = min(rr(az - (I2.cz || 0), y - I2.cy, I2.hx - 0.012, I2.hy - 0.012, I2.r), -x - (hl - 0.7));
        else e2 = -1;
        if (e2 > netzM) netzM = e2;
      }
      if (lf) { var c = Math.cos(lf.rot), s = Math.sin(lf.rot), px = az - lf.cz, py = y - lf.cy, qx = c * px + s * py, qy = -s * px + c * py; lens = min(rr(qx, qy, lf.hx, lf.hy, lf.r), x - (hl - 0.8)); led = min(rr(qx, qy + lf.hy * 0.2, lf.hx * 0.9, lf.hy * 0.3, lf.r * 0.5), x - (hl - 0.8)); }
      if (lr) { var c2 = Math.cos(lr.rot), s2 = Math.sin(lr.rot), px2 = az - lr.cz, py2 = y - lr.cy; lensR = min(rr(c2 * px2 + s2 * py2, -s2 * px2 + c2 * py2, lr.hx, lr.hy, lr.r), -x - (hl - 0.8)); }
      var ds2 = door2 ? rr(x - (door2.x0 + door2.x1) / 2, y - (door2.y0 + door2.y1) / 2, (door2.x1 - door2.x0) / 2, (door2.y1 - door2.y0) / 2, door2.r) : 1;
      o[0] = g; o[1] = dk; o[2] = ds; o[3] = dh; o[4] = netzM; o[5] = lensR; o[6] = ds2; o[7] = led;
    }

    // Abfragen an der Oberfläche
    function surfY(x, z) { var y = P.H + 0.3, i2; for (; y > 0; y -= 0.02) if (f(x, y, z) < 0) break; if (y <= 0) return 0; var a = y, b = y + 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(x, m, z) < 0) a = m; else b = m; } return (a + b) / 2; }
    function wandZ(x, y) { var z = hwM + 0.3, i2; for (; z > 0; z -= 0.02) if (f(x, y, z) < 0) break; if (z <= 0) return 0; var a = z, b = z + 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(x, y, m) < 0) a = m; else b = m; } return (a + b) / 2; }
    function endX(y, z, dir) { var x = dir * (hl + 0.3), i2; for (; dir * x > -hl; x -= dir * 0.02) if (f(x, y, z) < 0) break; var a = x, b = x + dir * 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(m, y, z) < 0) a = m; else b = m; } return (a + b) / 2; }
    return { f: f, masken: masken, surfY: surfY, wandZ: wandZ, endX: endX, hwf: hwf, yTop: yTop, yBot: yBot, wheels: wheels, hl: hl };
  }

  // Front- und Hecköffnungen sitzen genau so tief in der Oberfläche, wie es die Form an dieser Stelle erlaubt
  function einlaesseAusrichten(P) {
    var ins = P.intakes || [], brauch = ins.some(function (I) { return (I.t === "f" || I.t === "r") && I.tiefe; });
    if (!brauch) return;
    var P2 = {}, k; for (k in P) P2[k] = P[k]; P2.intakes = ins.filter(function (I) { return I.t !== "f" && I.t !== "r"; });
    var F2 = feldBauen(P2), hl = P.L / 2;
    P.intakes = ins.map(function (I) {
      if ((I.t !== "f" && I.t !== "r") || !I.tiefe) return I;
      var J = {}, kk; for (kk in I) J[kk] = I[kk];
      var dir = I.t === "f" ? 1 : -1, xs = F2.endX(I.cy, I.cz || 0, dir), cx = xs - dir * (I.tiefe - I.hz);
      J.dx = dir > 0 ? hl - cx : hl + cx; return J;
    });
  }

  /* ---------- Surface Nets: aus dem Formfeld ein Dreiecksnetz ---------- */
  var KANTEN = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  var NEWTON = 2;
  function netz(F, P, h, fertig) {
    var hl = P.L / 2, x0 = -hl - 0.15, y0 = 0.0, z0n = P.W / 2 + 0.2;
    var nx = Math.ceil((P.L + 0.3) / h) + 1, ny = Math.ceil((P.H + 0.15) / h) + 1, nzh = Math.ceil(z0n / h), nz = 2 * nzh + 1;
    var vals = new Float32Array(nx * ny * nz), k = nzh, f = F.f;
    function schritt() {
      var t0 = (window.performance || Date).now();
      while (k < nz && (window.performance || Date).now() - t0 < 12) {
        var z = (k - nzh) * h, kk = 2 * nzh - k;
        for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) { var v = f(x0 + i * h, y0 + j * h, z); vals[i + nx * (j + ny * k)] = v; vals[i + nx * (j + ny * kk)] = v; }
        k++;
      }
      if (k < nz) setTimeout(schritt, 0); else setTimeout(zieh, 0);
    }
    function zieh() {
      var cell = new Int32Array(nx * ny * nz).fill(-1), pos = [], i, j, kz, e, c;
      var cv = new Float32Array(8), nxy = nx * ny;
      for (kz = 0; kz < nz - 1; kz++) for (j = 0; j < ny - 1; j++) for (i = 0; i < nx - 1; i++) {
        var id = i + nx * j + nxy * kz, mask = 0;
        cv[0] = vals[id]; cv[1] = vals[id + 1]; cv[2] = vals[id + nx]; cv[3] = vals[id + nx + 1];
        cv[4] = vals[id + nxy]; cv[5] = vals[id + nxy + 1]; cv[6] = vals[id + nxy + nx]; cv[7] = vals[id + nxy + nx + 1];
        for (c = 0; c < 8; c++) if (cv[c] < 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        var sx = 0, sy = 0, sz = 0, n = 0;
        for (e = 0; e < 12; e++) {
          var a = KANTEN[e][0], b = KANTEN[e][1], va = cv[a], vb = cv[b];
          if ((va < 0) === (vb < 0)) continue;
          var tt = va / (va - vb);
          sx += (a & 1) + tt * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + tt * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += ((a >> 2) & 1) + tt * (((b >> 2) & 1) - ((a >> 2) & 1)); n++;
        }
        cell[id] = pos.length / 3;
        pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, (kz - nzh + sz / n) * h);
      }
      var idx = [];
      function quad(a, b, c2, d, flip) { if (a < 0 || b < 0 || c2 < 0 || d < 0) return; if (flip) idx.push(a, c2, b, a, d, c2); else idx.push(a, b, c2, a, c2, d); }
      for (kz = 1; kz < nz - 1; kz++) for (j = 1; j < ny - 1; j++) for (i = 1; i < nx - 1; i++) {
        var id2 = i + nx * j + nxy * kz, v0 = vals[id2] < 0;
        if ((vals[id2 + 1] < 0) !== v0) quad(cell[id2], cell[id2 - nx], cell[id2 - nx - nxy], cell[id2 - nxy], v0);
        if ((vals[id2 + nx] < 0) !== v0) quad(cell[id2], cell[id2 - 1], cell[id2 - 1 - nxy], cell[id2 - nxy], !v0);
        if ((vals[id2 + nxy] < 0) !== v0) quad(cell[id2], cell[id2 - 1], cell[id2 - 1 - nx], cell[id2 - nx], v0);
      }
      setTimeout(function () { verfeinern(pos, idx); }, 0);
    }
    function verfeinern(pos, idx) {
      var nv = pos.length / 3, P3 = new Float32Array(pos), N3 = new Float32Array(nv * 3), M = new Float32Array(nv * 8), o = new Float32Array(8), e = 0.004, v;
      for (v = 0; v < nv; v++) {
        var x = P3[v * 3], y = P3[v * 3 + 1], z = P3[v * 3 + 2];
        for (var it = 0; it < NEWTON; it++) {
          var f0 = f(x, y, z), gx = (f(x + e, y, z) - f0) / e, gy = (f(x, y + e, z) - f0) / e, gz = (f(x, y, z + e) - f0) / e, gg = gx * gx + gy * gy + gz * gz;
          if (gg < 1e-8) break;
          var s = f0 / gg, mv = sqrt(s * s * gg); if (mv > h) s *= h / mv;
          x -= s * gx; y -= s * gy; z -= s * gz;
        }
        var f1 = f(x, y, z), nx1 = (f(x + e, y, z) - f1) / e, ny1 = (f(x, y + e, z) - f1) / e, nz1 = (f(x, y, z + e) - f1) / e, nl = sqrt(nx1 * nx1 + ny1 * ny1 + nz1 * nz1) || 1;
        P3[v * 3] = x; P3[v * 3 + 1] = y; P3[v * 3 + 2] = z; N3[v * 3] = nx1 / nl; N3[v * 3 + 1] = ny1 / nl; N3[v * 3 + 2] = nz1 / nl;
        F.masken(x, y, z, o); for (var q = 0; q < 8; q++) M[v * 8 + q] = o[q];
      }
      // Dreiecke nach außen drehen
      var I = new Uint32Array(idx), t;
      for (t = 0; t < I.length; t += 3) {
        var a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
        var ux = P3[b] - P3[a], uy = P3[b + 1] - P3[a + 1], uz = P3[b + 2] - P3[a + 2], vx = P3[c] - P3[a], vy = P3[c + 1] - P3[a + 1], vz = P3[c + 2] - P3[a + 2];
        var cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        if (cx * (N3[a] + N3[b] + N3[c]) + cy * (N3[a + 1] + N3[b + 1] + N3[c + 1]) + cz * (N3[a + 2] + N3[b + 2] + N3[c + 2]) < 0) { var tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
      }
      var m0 = new Float32Array(nv * 4), m1 = new Float32Array(nv * 4);
      for (v = 0; v < nv; v++) { for (var q2 = 0; q2 < 4; q2++) { m0[v * 4 + q2] = M[v * 8 + q2]; m1[v * 4 + q2] = M[v * 8 + 4 + q2]; } }
      var g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(P3, 3)); g.setAttribute("normal", new T.BufferAttribute(N3, 3));
      g.setAttribute("aM0", new T.BufferAttribute(m0, 4)); g.setAttribute("aM1", new T.BufferAttribute(m1, 4));
      g.setIndex(new T.BufferAttribute(I, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
      fertig(g);
    }
    schritt();
  }

  /* ---------- Lack mit Masken (Fenster, Lichter, Fugen) ---------- */
  function lackWerte(hex, finish) {
    var o = { color: new T.Color(hex), metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 };
    if (finish === 1) { o.metalness = 0.9; o.roughness = 0.22; o.clearcoatRoughness = 0.03; }
    else if (finish === 2) { o.metalness = 0.12; o.roughness = 0.78; o.clearcoat = 0; }
    else if (finish === 3) { o.metalness = 1; o.roughness = 0.05; o.clearcoat = 0.3; o.envMapIntensity = 1.5; }
    return o;
  }
  function lackEinfach(hex, finish) { return new T.MeshPhysicalMaterial(lackWerte(hex, finish)); } // ohne Masken, für Anbauteile
  function lackMaterial(hex, finish, opt) {
    opt = opt || {};
    var m = new T.MeshPhysicalMaterial(lackWerte(hex, finish)), E = opt.E, U = { uCH: { value: opt.carbonHaube ? 1 : 0 } }, v4 = function (a, b, c, d) { return { value: new T.Vector4(a || 0, b || 0, c || 0, d || 0) }; };
    if (E) { // Lampen, Grill, Radkästen und Seitendetails werden im Shader pixelgenau gezeichnet (Zahlen kommen aus dem Entwurf)
      var P = E.P, W = E.F.wheels, z0 = { cz: 0, cy: 0, hx: 0, hy: 0, rot: 0, r: 0 }, lf = P.lampF || z0, lr = P.lampR || z0, g8 = E.F.hl - 0.8, S = P.stil || {};
      U.uW0 = v4(W[0].x, W[0].R, W[0].Ra, W[0].zin); U.uW1 = v4(W[1].x, W[1].R, W[1].Ra, W[1].zin);
      U.uLF = v4(lf.cz, lf.cy, lf.hx, lf.hy); U.uLF2 = v4(lf.rot, lf.r, g8, 0);
      U.uLR = v4(lr.cz, lr.cy, lr.hx, lr.hy); U.uLR2 = v4(lr.rot, lr.r, g8, 0);
      var gq = P.grill, hs = P.horse || (opt.horse ? { cy: 0.28, w: 0.15, h: 0.12 } : null), gs = S.gr != null ? S.gr : (gq && !P.nogrille ? 1 : 0);
      if (hs && S.gr == null) { gq = { cy: hs.cy, hx: hs.w, hy: hs.h }; gs = 4; }
      U.uGR = gq && gs > 0 ? v4(gq.cy, gq.hx, gq.hy, 1) : v4(0, 0, 0, 0);
      var sd = S.seite || null;
      U.uLS = v4(S.lf != null ? S.lf : (lf.x ? 4 : 0), S.lr || 0, gs, sd ? sd.s : 0);
      U.uSD = sd ? v4(sd.a, sd.b, sd.c, sd.d) : v4(0, 0, 0, 0); U.uSD2 = sd ? v4(sd.e, sd.f, 0, 0) : v4(0, 0, 0, 0);
      U.uKD = v4(S.dach ? 1 : 0, S.dachY || 9, S.chromGrill ? 1 : 0, 0);
      var vt = P.vent, v2 = P.vent2;
      U.uV0 = vt ? v4(vt.cx, vt.cz, vt.hx, vt.hz) : v4(0, 0, 0, 0); U.uV1 = v4(vt ? vt.rot : 0, vt ? vt.r : 0, vt ? 1 : 0, 0);
      U.uV2 = v2 ? v4(v2.cx, v2.cz, v2.hx, v2.hz) : v4(0, 0, 0, 0); U.uV3 = v4(v2 ? v2.rot : 0, v2 ? v2.r : 0, v2 ? 1 : 0, 0);
    }
    m.onBeforeCompile = function (sh) {
      var k; for (k in U) sh.uniforms[k] = U[k];
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aM0; attribute vec4 aM1; varying vec4 vM0; varying vec4 vM1; varying vec3 vNl; varying vec3 vPl;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvM0 = aM0; vM1 = aM1; vNl = normal; vPl = position;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\n" + FRAG_KOPF)
        .replace("#include <color_fragment>", "#include <color_fragment>\n" + FRAG_FARBE)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.09, gGlas); roughnessFactor = mix(roughnessFactor, 0.6, max(gRand, gDunkel)); roughnessFactor = mix(roughnessFactor, 0.32, gHFl); roughnessFactor = mix(roughnessFactor, 0.15, gChrom); roughnessFactor = mix(roughnessFactor, 0.12, gDach * 0.8);")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, gGlas); metalnessFactor = mix(metalnessFactor, 0.0, max(gRand, gDunkel)); metalnessFactor = mix(metalnessFactor, 0.3, gHFl); metalnessFactor = mix(metalnessFactor, 1.0, gChrom); metalnessFactor = mix(metalnessFactor, 0.85, gGr * gGrS); metalnessFactor = mix(metalnessFactor, 0.2, gDach);")
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - 0.92 * gGlas;\n#endif")
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 1.0 - 0.78 * gGlas;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.96, 0.9) * gLed * 3.0 + vec3(0.7, 0.85, 1.0) * gLV * 0.22 + vec3(0.9, 0.006, 0.004) * (gLH * 0.5 + gLHe * 1.5);");
    };
    return m;
  }
  // Fragment-Shader: Kopf (Hilfsfunktionen) und Farbteil (Fenster, Fugen, Lampen, Grill, Seitendetails)
  var FRAG_KOPF = [
    "varying vec4 vM0; varying vec4 vM1; varying vec3 vNl; varying vec3 vPl;",
    "uniform float uCH; uniform vec4 uW0; uniform vec4 uW1; uniform vec4 uLF; uniform vec4 uLF2; uniform vec4 uLR; uniform vec4 uLR2; uniform vec4 uV0; uniform vec4 uV1; uniform vec4 uV2; uniform vec4 uV3; uniform vec4 uGR; uniform vec4 uLS; uniform vec4 uSD; uniform vec4 uSD2; uniform vec4 uKD;",
    "float aa(float v){ float w = max(fwidth(v), 1e-5); return clamp(v / w + 0.5, 0.0, 1.0); }",
    "float rrG(vec2 p, vec2 h, float r){ vec2 q = abs(p) - (h - r); return -(length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r); }",
    "float radD(vec4 w){ vec2 d = vec2(vPl.x - w.x, vPl.y - w.y); return min(0.014 - (length(d) - w.z), abs(vPl.z) - (w.w - 0.03)); }",
    "vec2 abRot(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }",
    "float abEll(vec2 p, vec2 h){ return (1.0 - length(p / h)) * min(h.x, h.y); }",
    "float abSeg(vec2 p, vec2 a, vec2 b, float t){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return t - length(pa - ba * h); }",
    "float abVent(vec4 a, vec4 b){ vec2 pv = abRot(vec2(vPl.x - a.x, abs(vPl.z) - a.y), b.x); return aa(rrG(pv, a.zw, b.y)) * smoothstep(0.5, 0.8, vNl.y) * b.z; }",
    "float abLamelle(vec4 a, vec4 b){ vec2 pv = abRot(vec2(vPl.x - a.x, abs(vPl.z) - a.y), b.x); return smoothstep(0.25, 0.55, abs(fract(pv.x * 16.0) - 0.5)); }"
  ].join("\n");
  var FRAG_FARBE = [
    "vec3 abLack = diffuseColor.rgb;",
    "float gGlas = aa(vM0.x); float gRand = aa(vM0.x + 0.014) - gGlas;",
    "float gDunkel = max(aa(vM0.y), max(smoothstep(-0.03, 0.01, radD(uW0)), smoothstep(-0.03, 0.01, radD(uW1))));",
    "float gTuer = clamp((1.0 - aa(abs(vM0.z) - 0.0022)) + (1.0 - aa(abs(vM1.z) - 0.0022)), 0.0, 1.0) * smoothstep(0.55, 0.8, abs(vNl.z));",
    "float gHaubeN = smoothstep(0.6, 0.85, vNl.y);",
    "float gHaube = (1.0 - aa(abs(vM0.w) - 0.0022)) * gHaubeN;",
    "float gHFl = aa(vM0.w) * gHaubeN * uCH;",
    // Scheinwerfer: 0 Rechteck, 1 Schlitz, 2 rund, 3 zwei runde, 4 X, 5 Y, 6 drei übereinander, 7 vier Streifen, 8 oval, 9 L, 10 Lichtband, 11 Augenhöhle
    "float abFn = smoothstep(0.1, 0.4, vNl.x); float abFl = vPl.x - uLF2.z;",
    "vec2 pF = vec2(abs(vPl.z) - uLF.x, vPl.y - uLF.y); vec2 qF = abRot(pF, uLF2.x); vec2 hF = uLF.zw; float rF = uLF2.y;",
    "float fL = -1.0, fE = -1.0, fC = -1.0, fP = -1.0; float abS = uLS.x;",
    "if (hF.x > 0.0) {",
    " if (abS < 0.5) { fL = rrG(qF, hF, rF); fE = rrG(vec2(qF.x, qF.y - hF.y * 0.6), vec2(hF.x * 0.9, hF.y * 0.14), rF * 0.3); float lp = length(vec2(qF.x + hF.x * 0.32, qF.y + hF.y * 0.12)); fP = 0.011 - abs(lp - hF.y * 0.42); fE = max(fE, hF.y * 0.16 - lp); fC = rrG(qF, hF + 0.012, rF + 0.012); }",
    " else if (abS < 1.5) { fL = rrG(qF, hF, rF); fE = rrG(qF, vec2(hF.x * 0.97, hF.y * 0.5), rF * 0.5); fC = rrG(qF, hF + 0.008, rF + 0.008); }",
    " else if (abS < 2.5) { float d = length(qF); fL = hF.y - d; fC = hF.y + 0.016 - d; fP = 0.012 - abs(d - hF.y * 0.55); fE = max(hF.y * 0.2 - d, min(0.006 - abs(d - hF.y * 0.82), -qF.y - hF.y * 0.25)); }",
    " else if (abS < 3.5) { vec2 q2 = vec2(abs(qF.x) - hF.x * 0.5, qF.y); float d = length(q2), rk = min(hF.y, hF.x * 0.46); fL = max(rk - d, rrG(qF, vec2(hF.x * 0.5, rk * 0.85), rk * 0.8)); fC = fL + 0.012; fE = rk * 0.22 - d; fP = 0.01 - abs(d - rk * 0.62); }",
    " else if (abS < 4.5) { vec2 q2 = abRot(pF, -uLF2.x); fL = max(rrG(qF, hF, rF), rrG(q2, vec2(hF.x * 0.7, hF.y), rF)); fE = fL; }",
    " else if (abS < 5.5) { fL = rrG(qF, hF, min(rF, 0.01)); fC = fL + 0.01; float t = max(0.006, hF.y * 0.12); vec2 J = vec2(hF.x * 0.1, 0.0); fE = max(abSeg(qF, vec2(-hF.x * 0.86, 0.0), J, t), max(abSeg(qF, J, vec2(hF.x * 0.84, hF.y * 0.7), t), abSeg(qF, J, vec2(hF.x * 0.84, -hF.y * 0.7), t))); }",
    " else if (abS < 6.5) { float sp = hF.y * 0.7; vec2 q2 = vec2(qF.x, qF.y - clamp(floor(qF.y / sp + 0.5), -1.0, 1.0) * sp); fL = rrG(q2, vec2(hF.x, sp * 0.38), sp * 0.32); fE = rrG(q2, vec2(hF.x * 0.82, sp * 0.13), sp * 0.12); fC = rrG(qF, hF + vec2(0.01, 0.01), sp * 0.4); }",
    " else if (abS < 7.5) { float sp = hF.x * 0.5; vec2 q2 = vec2(qF.x + hF.x - (clamp(floor((qF.x + hF.x) / sp), 0.0, 3.0) + 0.5) * sp, qF.y); fE = rrG(q2, vec2(sp * 0.22, hF.y * 0.86), 0.006); fL = rrG(qF, hF + vec2(0.012, 0.0), rF); }",
    " else if (abS < 8.5) { fL = abEll(qF, hF); fC = abEll(qF, hF + 0.014); vec2 pj = qF - vec2(hF.x * 0.3, -hF.y * 0.1); fE = max(rrG(qF - vec2(-hF.x * 0.1, hF.y * 0.55), vec2(hF.x * 0.62, hF.y * 0.11), hF.y * 0.1), hF.y * 0.14 - length(pj)); fP = 0.01 - abs(length(pj) - hF.y * 0.36); }",
    " else if (abS < 9.5) { fL = rrG(qF, hF, rF); fC = rrG(qF, hF + 0.01, rF + 0.01); fE = max(rrG(qF - vec2(0.0, -hF.y * 0.74), vec2(hF.x * 0.94, hF.y * 0.13), 0.004), rrG(qF - vec2(hF.x * 0.84, 0.0), vec2(hF.x * 0.1, hF.y * 0.86), 0.004)); float lp = length(vec2(qF.x + hF.x * 0.25, qF.y + hF.y * 0.05)); fP = 0.009 - abs(lp - hF.y * 0.4); }",
    " else if (abS < 10.5) { fL = rrG(qF, hF, rF); fE = rrG(vec2(qF.x, qF.y - hF.y * 0.55), vec2(hF.x * 0.96, hF.y * 0.17), 0.004); fE = max(fE, rrG(vec2(abs(vPl.z), vPl.y - uLF.y - hF.y * 0.55), vec2(uLF.x, 0.0055), 0.003)); fC = rrG(qF, hF + 0.008, rF + 0.008); }",
    " else { fL = max(rrG(qF, vec2(hF.x, hF.y * 0.55), hF.y * 0.55), hF.y - length(qF - vec2(hF.x - hF.y, hF.y * 0.35))); fE = max(rrG(qF - vec2(-hF.x * 0.1, -hF.y * 0.3), vec2(hF.x * 0.8, hF.y * 0.1), 0.006), rrG(qF - vec2(hF.x * 0.62, hF.y * 0.15), vec2(hF.x * 0.08, hF.y * 0.5), 0.006)); fC = fL + 0.01; vec2 pj = qF - vec2(hF.x * 0.1, hF.y * 0.15); fP = 0.01 - abs(length(pj) - hF.y * 0.3); }",
    "}",
    "float gLV = aa(min(fL, abFl)) * abFn; float gLed = aa(min(fE, abFl)) * abFn; float gRim = clamp(aa(min(fC, abFl)) * abFn - gLV, 0.0, 1.0); float gPrj = aa(min(fP, abFl)) * abFn;",
    // Rückleuchten: 0 Rechteck, 1 Band, 2 zwei runde, 3 C, 4 Y, 5 hoch, 6 X, 7 drei Streifen, 8 schmal, 9 Ring, 10 zwei Ringe
    "float abRn = smoothstep(0.1, 0.4, -vNl.x); float abRl = -vPl.x - uLR2.z;",
    "vec2 pR = vec2(abs(vPl.z) - uLR.x, vPl.y - uLR.y); vec2 qR = abRot(pR, uLR2.x); vec2 hR = uLR.zw; float rR = uLR2.y; float rL = -1.0, rE = -1.0; float abT = uLS.y;",
    "if (hR.x > 0.0) {",
    " if (abT < 0.5) { rL = rrG(qR, hR, rR); rE = rrG(qR, vec2(hR.x * 0.9, hR.y * 0.4), rR * 0.4); }",
    " else if (abT < 1.5) { rL = max(rrG(qR, hR, rR), rrG(vec2(abs(vPl.z), vPl.y - uLR.y), vec2(uLR.x, max(0.008, hR.y * 0.32)), 0.004)); rE = rL - hR.y * 0.3; }",
    " else if (abT < 2.5) { vec2 q2 = vec2(abs(qR.x) - hR.x * 0.5, qR.y); float d = length(q2), rk = min(hR.y, hR.x * 0.45); rL = rk - d; rE = max(rk * 0.32 - d, 0.007 - abs(d - rk * 0.74)); }",
    " else if (abT < 3.5) { float d = length(qR); rL = min(0.012 + hR.y * 0.13 - abs(d - hR.y * 0.78), qR.x + hR.y * 0.2); rE = rL - 0.005; }",
    " else if (abT < 4.5) { float t = max(0.009, hR.y * 0.2); vec2 J = vec2(hR.x * 0.05, 0.0); rL = max(abSeg(qR, vec2(-hR.x * 0.9, 0.0), J, t), max(abSeg(qR, J, vec2(hR.x * 0.86, hR.y * 0.8), t), abSeg(qR, J, vec2(hR.x * 0.86, -hR.y * 0.8), t))); rE = rL - 0.004; }",
    " else if (abT < 5.5) { rL = rrG(qR, hR, rR); rE = rrG(qR, vec2(hR.x * 0.42, hR.y * 0.9), rR * 0.5); }",
    " else if (abT < 6.5) { vec2 q2 = abRot(pR, -uLR2.x); rL = max(rrG(qR, hR, rR), rrG(q2, hR, rR)); rE = rL - 0.004; }",
    " else if (abT < 7.5) { float sp = hR.x * 0.66; vec2 q2 = vec2(qR.x - clamp(floor(qR.x / sp + 0.5), -1.0, 1.0) * sp, qR.y); rL = rrG(q2, vec2(sp * 0.3, hR.y), 0.008); rE = rL - 0.004; }",
    " else if (abT < 8.5) { rL = rrG(qR, hR, rR); rE = rrG(qR, vec2(hR.x * 0.96, hR.y * 0.5), rR * 0.5); }",
    " else if (abT < 9.5) { float d = length(qR); rL = hR.y - d; rE = max(0.012 - abs(d - hR.y * 0.7), hR.y * 0.22 - d); }",
    " else { vec2 q2 = vec2(abs(qR.x) - hR.x * 0.5, qR.y); float d = length(q2), rk = min(hR.y, hR.x * 0.45); rL = rk - d; rE = 0.011 - abs(d - rk * 0.7); }",
    "}",
    "float gLH = aa(min(rL, abRl)) * abRn; float gLHe = aa(min(rE, abRl)) * abRn;",
    // Grill: 1 breit, 2 Niere, 3 Sechseck, 4 Hufeisen, 5 Schild, 6 Tempel, 7 oval, 8 Netz, 9 Mund, 10 Spindel, 11 Schlitz
    "float abFg = smoothstep(0.3, 0.6, vNl.x) * step(uLF2.z + 0.3, vPl.x) * uGR.w; vec2 pg = vec2(abs(vPl.z), vPl.y - uGR.x); vec2 hg = uGR.yz;",
    "float gD = -1.0, gC = -1.0, abMu = 0.0; float abG = uLS.z;",
    "if (uGR.w > 0.5) {",
    " if (abG < 1.5) { gD = rrG(pg, hg, 0.035); gC = rrG(pg, hg + 0.014, 0.045); }",
    " else if (abG < 2.5) { vec2 pk = vec2(pg.x - hg.x * 0.52, pg.y); vec2 hk = vec2(hg.x * 0.44, hg.y); float rk = min(hk.x, hk.y) * 0.45; gD = rrG(pk, hk, rk); gC = rrG(pk, hk + 0.013, rk + 0.013); abMu = 1.0; }",
    " else if (abG < 3.5) { float o = min(rrG(pg, hg, 0.02), (hg.x + hg.y * 0.5 - pg.x - abs(pg.y + hg.y * 0.15) * 0.75) * 0.78); gD = o; gC = o + 0.012; abMu = 2.0; }",
    " else if (abG < 4.5) { float o = rrG(pg, hg, min(hg.x, hg.y) * 0.95); gD = o; gC = min(0.011 - abs(o), pg.y + hg.y * 0.45) + 0.0; abMu = 2.0; }",
    " else if (abG < 5.5) { float sh = min(rrG(pg - vec2(0.0, hg.y * 0.1), vec2(hg.x * 0.2, hg.y * 0.9), 0.03), ((pg.y + hg.y * 0.8) * 0.45 - pg.x) * 0.9); float sl = rrG(vec2(pg.x - hg.x * 0.66, pg.y + hg.y * 0.5), vec2(hg.x * 0.3, hg.y * 0.2), 0.02); gD = max(sh, sl); gC = sh + 0.012; abMu = 2.0; }",
    " else if (abG < 6.5) { gD = rrG(pg, hg, 0.015); gC = rrG(pg, hg + 0.022, 0.02); abMu = 1.0; }",
    " else if (abG < 7.5) { gD = abEll(pg, hg); gC = abEll(pg, hg + 0.014); abMu = 1.0; }",
    " else if (abG < 8.5) { gD = rrG(pg, hg, 0.05); abMu = 2.0; }",
    " else if (abG < 9.5) { gD = rrG(pg, hg, hg.y * 0.95); abMu = 2.0; }",
    " else if (abG < 10.5) { float wv = hg.x * (0.5 + 0.5 * abs(pg.y) / hg.y); gD = min(wv - pg.x, hg.y - abs(pg.y)); gC = gD + 0.012; abMu = 2.0; }",
    " else { gD = rrG(pg, vec2(hg.x, hg.y * 0.35), hg.y * 0.35); }",
    "}",
    "if (uKD.z < 0.5 && abG > 7.5 && abG < 9.5) gC = -1.0;",
    "float gGrS; if (abMu < 0.5) gGrS = smoothstep(0.28, 0.42, abs(fract(pg.y * 34.0) - 0.5)); else if (abMu < 1.5) gGrS = smoothstep(0.3, 0.44, abs(fract(pg.x * 30.0) - 0.5)); else { float m1 = abs(fract((pg.x + pg.y) * 26.0) - 0.5), m2 = abs(fract((pg.x - pg.y) * 26.0) - 0.5); gGrS = smoothstep(0.36, 0.46, max(m1, m2)) * 0.6; }",
    "float gGr = aa(gD) * abFg; float gGrF = clamp(aa(gC) * abFg - gGr, 0.0, 1.0);",
    // Seite: 1 Kiemen, 2 Bullaugen, 3 C-Linie (mit dunkler Innenfläche)
    "float abSn = smoothstep(0.5, 0.75, abs(vNl.z)); float gSeite = 0.0, gSeiteC = 0.0, gFin = 0.0;",
    "if (uLS.w > 0.5 && uLS.w < 1.5) { float inb = step(uSD.x, vPl.x) * step(vPl.x, uSD.y) * step(uSD.z, vPl.y) * step(vPl.y, uSD.w); gFin = inb * abSn * (1.0 - smoothstep(0.12, 0.2, abs(fract(vPl.y / uSD2.x) - 0.5))); }",
    "else if (uLS.w > 1.5 && uLS.w < 2.5) { vec2 pp = vec2(vPl.x - uSD.x, vPl.y - uSD.y); pp.x -= clamp(floor(pp.x / uSD.z + 0.5), 0.0, uSD2.x - 1.0) * uSD.z; float e = abEll(pp, uSD.ww * vec2(1.0, uSD2.y)); gSeite = aa(e) * abSn; gSeiteC = clamp(aa(e + 0.007) * abSn - gSeite, 0.0, 1.0); }",
    "float gTon = 0.0;",
    "if (uLS.w > 2.5) { vec2 pc = vec2((vPl.x - uSD.x) / uSD.z, (vPl.y - uSD.y) / uSD.w); float e = (length(pc) - 1.0) * min(uSD.z, uSD.w); float cl = min(0.007 - abs(e), uSD.x + uSD.z * 0.2 - vPl.x); gSeiteC = aa(cl) * abSn; gTon = aa(-e - 0.011) * abSn * uSD2.x; }",
    "float gDach = uKD.x * step(uKD.y, vPl.y) * smoothstep(0.45, 0.75, vNl.y) * (1.0 - gGlas);",
    // Mischen
    "float gWeb = abs(mod(floor(vPl.x * 70.0) + floor(vPl.z * 70.0), 2.0) - 1.0) * 0.5 + 0.5;",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.019, 0.022) * gWeb, gHFl);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.016, 0.017, 0.02), max(gDach, gSeite));",
    "diffuseColor.rgb = mix(diffuseColor.rgb, abLack * 0.55, gTon);",
    "diffuseColor.rgb *= 1.0 - 0.8 * clamp(gTuer + gHaube, 0.0, 1.0);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.011, 0.018), gGlas);",
    "float gVent = abVent(uV0, uV1), gVent2 = abVent(uV2, uV3);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012) + vec3(0.03) * abLamelle(uV0, uV1), gVent);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012) + vec3(0.04) * abLamelle(uV2, uV3), gVent2);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), max(gRand, gDunkel));",
    "diffuseColor.rgb = mix(diffuseColor.rgb, abLack, gFin);",
    "float gNetz = aa(vM1.x) * (1.0 - gGlas); float abM1 = abs(fract((vPl.x + vPl.y + vPl.z) * 22.0) - 0.5), abM2 = abs(fract((vPl.x - vPl.y + vPl.z) * 22.0) - 0.5);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008) + vec3(0.07) * smoothstep(0.34, 0.47, max(abM1, abM2)), gNetz);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01) + vec3(0.3) * gGrS, gGr);",
    "float gChrom = max(gGrF, max(gRim, gSeiteC));",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.68), gChrom);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.03, 0.04), gLV);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.72, 0.76), gPrj);",
    "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.002, 0.004), max(gLH, gLHe));"
  ].join("\n");


  /* ---------- Zwischenspeicher: ein Körper pro Typ ---------- */
  var cache = {}, cacheReihe = [];
  function koerper(P0, id, wide, qualitaet, fertig) {
    var key = id + (wide ? "+" : "") + "@" + qualitaet, ix = cacheReihe.indexOf(key);
    if (ix >= 0) { cacheReihe.splice(ix, 1); cacheReihe.push(key); }
    if (cache[key] && cache[key].geo) { fertig(cache[key]); return; }
    if (cache[key] && cache[key].wartend) { cache[key].wartend.push(fertig); return; }
    var P = {}, k; for (k in P0) P[k] = P0[k]; P.wide = !!wide;
    einlaesseAusrichten(P);
    var F = feldBauen(P), entry = cache[key] = { wartend: [fertig], P: P, F: F, geo: null };
    cacheReihe.push(key);
    while (cacheReihe.length > 10) { var alt = cacheReihe.shift(), e = cache[alt]; if (e && e.geo) e.geo.dispose(); if (e && !e.wartend) delete cache[alt]; }
    netz(F, P, qualitaet, function (g) { g.userData.keep = true; entry.geo = g; var w = entry.wartend; entry.wartend = null; w.forEach(function (cb) { cb(entry); }); });
  }

  /* ---------- Bauteile ---------- */
  function n2(a) { var l = sqrt(a[0] * a[0] + a[1] * a[1]) || 1; return [a[0] / l, a[1] / l]; }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function len3(a) { return sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1; }
  function nrm3(a) { var l = len3(a); return [a[0] / l, a[1] / l, a[2] / l]; }
  // Ein 2D-Profil (gegen den Uhrzeigersinn) entlang einer Linie ziehen: Punkt = o + s * (a*u + b*v). st = Liste von {o, u, v, s}
  function strang(profil, st, mat) {
    var np = profil.length, ns = st.length, pos = [], nor = [], idx = [], i, j, en = [], ring = [];
    for (j = 0; j < np; j++) { var p0 = profil[j], p1 = profil[(j + 1) % np]; en.push(n2([p1[1] - p0[1], -(p1[0] - p0[0])])); }
    for (j = 0; j < np; j++) {
      var ep = en[(j + np - 1) % np], ec = en[j], eN = en[(j + 1) % np];
      ring.push({ p: profil[j], n: ep[0] * ec[0] + ep[1] * ec[1] > 0.7 ? n2([ep[0] + ec[0], ep[1] + ec[1]]) : ec });
      ring.push({ p: profil[(j + 1) % np], n: ec[0] * eN[0] + ec[1] * eN[1] > 0.7 ? n2([ec[0] + eN[0], ec[1] + eN[1]]) : ec });
    }
    var nr = ring.length;
    function pt(S, a, b) { var sc = S.s || 1; return [S.o[0] + sc * (a * S.u[0] + b * S.v[0]), S.o[1] + sc * (a * S.u[1] + b * S.v[1]), S.o[2] + sc * (a * S.u[2] + b * S.v[2])]; }
    for (i = 0; i < ns; i++) {
      var S = st[i];
      for (j = 0; j < nr; j++) {
        var q = pt(S, ring[j].p[0], ring[j].p[1]); pos.push(q[0], q[1], q[2]);
        nor.push(ring[j].n[0] * S.u[0] + ring[j].n[1] * S.v[0], ring[j].n[0] * S.u[1] + ring[j].n[1] * S.v[1], ring[j].n[0] * S.u[2] + ring[j].n[1] * S.v[2]);
      }
    }
    for (i = 0; i < ns - 1; i++) for (j = 0; j < np; j++) {
      var q0 = i * nr + 2 * j, q1 = q0 + 1, q2 = (i + 1) * nr + 2 * j + 1, q3 = (i + 1) * nr + 2 * j;
      idx.push(q0, q1, q2, q0, q2, q3);
    }
    [0, ns - 1].forEach(function (ci) {
      var S = st[ci], c0 = pos.length / 3, ca = 0, cb = 0, d = ci === 0 ? nrm3(sub3(st[1].o, st[0].o)) : nrm3(sub3(st[ns - 1].o, st[ns - 2].o)), sg = ci === 0 ? -1 : 1, jj, q;
      for (jj = 0; jj < np; jj++) { q = pt(S, profil[jj][0], profil[jj][1]); pos.push(q[0], q[1], q[2]); nor.push(sg * d[0], sg * d[1], sg * d[2]); ca += profil[jj][0]; cb += profil[jj][1]; }
      q = pt(S, ca / np, cb / np); pos.push(q[0], q[1], q[2]); nor.push(sg * d[0], sg * d[1], sg * d[2]);
      for (jj = 0; jj < np; jj++) idx.push(c0 + np, c0 + jj, c0 + (jj + 1) % np);
    });
    var t, a3, b3, c3;
    for (t = 0; t < idx.length; t += 3) {
      a3 = idx[t] * 3; b3 = idx[t + 1] * 3; c3 = idx[t + 2] * 3;
      var ux = pos[b3] - pos[a3], uy = pos[b3 + 1] - pos[a3 + 1], uz = pos[b3 + 2] - pos[a3 + 2], vx = pos[c3] - pos[a3], vy = pos[c3 + 1] - pos[a3 + 1], vz = pos[c3 + 2] - pos[a3 + 2];
      var cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * (nor[a3] + nor[b3] + nor[c3]) + cy * (nor[a3 + 1] + nor[b3 + 1] + nor[c3 + 1]) + cz * (nor[a3 + 2] + nor[b3 + 2] + nor[c3 + 2]) < 0) { var tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
    }
    var uv = [], nv = pos.length / 3, v;
    for (v = 0; v < nv; v++) {
      var ax = abs(nor[v * 3]), ay = abs(nor[v * 3 + 1]), az2 = abs(nor[v * 3 + 2]);
      if (ay >= ax && ay >= az2) uv.push(pos[v * 3], pos[v * 3 + 2]); else if (ax >= az2) uv.push(pos[v * 3 + 2], pos[v * 3 + 1]); else uv.push(pos[v * 3], pos[v * 3 + 1]);
    }
    var g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeBoundingSphere();
    return new T.Mesh(g, mat);
  }
  function ebene(o, u, v, s) { return { o: o, u: u, v: v, s: s }; }
  // Tragflächen-Profil (a = Sehne, b = Dicke), gegen den Uhrzeigersinn
  function fluegelProfil(c, t, m) {
    var N = 9, bo = [], to = [], i;
    for (i = 0; i <= N; i++) {
      var th = i / N * PI, sx = (1 - Math.cos(th)) / 2;
      var yt = 5 * t * (0.2969 * sqrt(sx) - 0.126 * sx - 0.3516 * sx * sx + 0.2843 * sx * sx * sx - 0.1036 * sx * sx * sx * sx), yc = m * 4 * sx * (1 - sx);
      bo.push([c * sx, c * (yc - yt)]); to.push([c * sx, c * (yc + yt)]);
    }
    return bo.concat(to.reverse().slice(0, N));
  }
  var CARBON = null;
  function carbonMat() {
    if (CARBON) return CARBON;
    var cv = document.createElement("canvas"); cv.width = cv.height = 128; var x = cv.getContext("2d"), bx, by, k;
    x.fillStyle = "#08090b"; x.fillRect(0, 0, 128, 128);
    for (by = 0; by < 8; by++) for (bx = 0; bx < 8; bx++) {
      var hor = ((bx + by) & 1) === 0;
      for (k = 0; k < 4; k++) {
        var gr = hor ? x.createLinearGradient(0, by * 16 + k * 4, 0, by * 16 + k * 4 + 4) : x.createLinearGradient(bx * 16 + k * 4, 0, bx * 16 + k * 4 + 4, 0);
        gr.addColorStop(0, "#1b1d22"); gr.addColorStop(0.5, "#34373e"); gr.addColorStop(1, "#0c0d10"); x.fillStyle = gr;
        if (hor) x.fillRect(bx * 16, by * 16 + k * 4, 16, 3.4); else x.fillRect(bx * 16 + k * 4, by * 16, 3.4, 16);
      }
    }
    var tex = new T.CanvasTexture(cv); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(9, 9); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
    CARBON = new T.MeshPhysicalMaterial({ map: tex, metalness: 0.45, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.06 });
    CARBON.userData.keep = true; tex.userData.keep = true;
    return CARBON;
  }
  var PLATTE = null;
  function plattenMat() {
    if (PLATTE) return PLATTE;
    var cv = document.createElement("canvas"); cv.width = 256; cv.height = 64; var x = cv.getContext("2d");
    x.fillStyle = "#f4f4ef"; x.fillRect(0, 0, 256, 64); x.strokeStyle = "#111"; x.lineWidth = 3; x.strokeRect(2, 2, 252, 60);
    x.fillStyle = "#1f4fb8"; x.fillRect(4, 4, 26, 56); x.fillStyle = "#fff"; x.font = "bold 14px sans-serif"; x.textAlign = "center"; x.fillText("D", 17, 52);
    x.fillStyle = "#ffd800"; for (var i = 0; i < 8; i++) { x.beginPath(); x.arc(17 + 8 * Math.cos(i * 0.785), 18 + 8 * Math.sin(i * 0.785), 1.5, 0, 7); x.fill(); }
    x.fillStyle = "#111"; x.font = "bold 40px sans-serif"; x.textAlign = "center"; x.fillText("THE BOT", 148, 47);
    var tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4; tex.userData.keep = true;
    PLATTE = new T.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.0 }); PLATTE.userData.keep = true;
    return PLATTE;
  }
  var GLOW = null;
  function glowTex() {
    if (GLOW) return GLOW;
    var cv = document.createElement("canvas"); cv.width = cv.height = 128; var x = cv.getContext("2d"), g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.45, "rgba(255,255,255,.35)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    GLOW = new T.CanvasTexture(cv); GLOW.userData.keep = true; return GLOW;
  }

  /* ---------- Räder ---------- */
  var STIL = [
    null,
    { n: 5, form: "y", m: 0xcfd4dc, met: 1, rau: 0.2, lip: 0xeef1f5 },   // Sport-Felgen
    { n: 12, form: "d", m: 0x15171b, met: 0.8, rau: 0.3, lip: 0x1d1f24 }, // Mehrspeichen Schwarz
    { n: 6, form: "b", m: 0xf2f4f8, met: 1, rau: 0.04, lip: 0xffffff },    // Chrom
    { n: 7, form: "s", m: 0xdcae33, met: 1, rau: 0.14, lip: 0xdcae33 }     // Carbon-Gold
  ];
  var SERIE = [
    { n: 5, form: "d", hw: 0.075, twin: 0.12, m: 0xb4b9c1, met: 0.95, rau: 0.22, lip: 0xc8cdd5 },
    { n: 5, form: "y", m: 0x8d939d, met: 0.9, rau: 0.28, lip: 0xa6acb4 },
    { n: 8, form: "d", hw: 0.05, twin: 0.07, m: 0x4a4f58, met: 0.9, rau: 0.26, lip: 0x9ea4ac }
  ];
  function speiche(form, rh, rr, n, hwo) {
    var s = new T.Shape(), hw1 = Math.min(0.26, 1.05 / n) * rr, hw0 = hw1 * 0.62;
    if (form === "b") { hw1 = Math.min(0.26, 1.2 / n) * rr; hw0 = hw1 * 0.5; }
    if (form === "d") { hw1 = (hwo || 0.05) * rr; hw0 = hw1 * 0.92; }
    if (form === "y") {
      var hwS = 0.07 * rr, py = 0.97 * rr * Math.sin(PI / n * 0.5), hwP = 0.062 * rr;
      s.moveTo(rh, -0.09 * rr); s.lineTo(0.5 * rr, -hwS); s.lineTo(0.97 * rr, -py - hwP); s.lineTo(0.97 * rr, -py + hwP); s.lineTo(0.7 * rr, -0.014 * rr);
      s.lineTo(0.7 * rr, 0.014 * rr); s.lineTo(0.97 * rr, py - hwP); s.lineTo(0.97 * rr, py + hwP); s.lineTo(0.5 * rr, hwS); s.lineTo(rh, 0.09 * rr); s.closePath();
    } else {
      s.moveTo(rh, -hw0); s.lineTo(0.97 * rr, -hw1); s.lineTo(0.97 * rr, hw1); s.lineTo(rh, hw0); s.closePath();
    }
    return s;
  }
  function geoTeil(geo, m4) { var g2 = geo.clone(); if (m4) g2.applyMatrix4(m4); return g2; }
  function verschmelze(liste) { // mehrere (indizierte) Geometrien zu einer
    var pos = [], nor = [], uv = [], idx = [], off = 0;
    liste.forEach(function (g) {
      var p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, i;
      for (i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
      if (g.index) { for (i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off); } else { for (i = 0; i < p.count; i++) idx.push(i + off); }
      off += p.count; g.dispose();
    });
    var o = new T.BufferGeometry();
    o.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); o.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); o.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); o.setIndex(idx);
    o.computeBoundingSphere(); return o;
  }
  var TIRE_MAT = null;
  function radBauen(P, w, st, variant, arch) { // Rad um die z-Achse (Außenseite = +z), Mittelpunkt = Ursprung
    var R = w.R, tw = w.tw + (P.wide ? 0.03 : 0), rr = R - tw * P.aspekt, zf = tw / 2 - 0.035, dish = 0.045 + (arch === "suv" ? 0.01 : 0.0);
    var S = st > 0 ? STIL[st] : (P.serie || SERIE[variant % 3]), g = new T.Group(), sport = arch === "super" || arch === "hyper" || arch === "sport", i, k;
    if (!TIRE_MAT) { TIRE_MAT = new T.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.86, metalness: 0 }); TIRE_MAT.userData.keep = true; }
    // Reifen: Profil mit Wölbung der Flanke und Rillen im Laufstreifen
    var pr = [], sw = R - rr, h2 = tw / 2;
    pr.push(new T.Vector2(rr + 0.002, -h2 + 0.022), new T.Vector2(rr + 0.02, -h2 + 0.004), new T.Vector2(rr + sw * 0.3, -h2 - 0.002), new T.Vector2(rr + sw * 0.72, -h2 + 0.004),
      new T.Vector2(R - sw * 0.1, -h2 + tw * 0.08), new T.Vector2(R - 0.004, -h2 + tw * 0.2), new T.Vector2(R, -h2 + tw * 0.3));
    var gr = [-0.2, 0.0, 0.2];
    for (i = 0; i < gr.length; i++) { var gz = gr[i] * tw; pr.push(new T.Vector2(R, gz - 0.016), new T.Vector2(R - 0.006, gz - 0.011), new T.Vector2(R - 0.006, gz + 0.011), new T.Vector2(R, gz + 0.016)); }
    pr.push(new T.Vector2(R, h2 - tw * 0.3), new T.Vector2(R - 0.004, h2 - tw * 0.2), new T.Vector2(R - sw * 0.1, h2 - tw * 0.08), new T.Vector2(rr + sw * 0.72, h2 - 0.004), new T.Vector2(rr + sw * 0.3, h2 + 0.002), new T.Vector2(rr + 0.02, h2 - 0.004), new T.Vector2(rr + 0.002, h2 - 0.022));
    var tg = new T.LatheGeometry(pr, 64); tg.rotateX(PI / 2);
    g.add(new T.Mesh(tg, TIRE_MAT));
    // Felge: Speichen, Lippe, Nabe
    var fm = new T.MeshStandardMaterial({ color: S.m, metalness: S.met, roughness: S.rau, envMapIntensity: 1.3 }), parts = [], rh = rr * 0.2;
    var shp = speiche(S.form, rh, rr, S.n, S.hw), eg = new T.ExtrudeGeometry(shp, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.0035, bevelSegments: 1, curveSegments: 1 });
    var ep = eg.attributes.position, hubR = rh;
    for (i = 0; i < ep.count; i++) { var ex = ep.getX(i), ey = ep.getY(i), er = sqrt(ex * ex + ey * ey), tt = clamp((er - hubR) / (rr * 0.97 - hubR), 0, 1); ep.setZ(i, ep.getZ(i) + zf - dish * Math.pow(1 - tt, 1.6) - 0.02); }
    eg.computeVertexNormals();
    for (k = 0; k < S.n; k++) {
      if (S.twin) { [-1, 1].forEach(function (sg) { parts.push(geoTeil(eg, new T.Matrix4().makeRotationZ(k / S.n * PI * 2 + 0.2 + sg * S.twin))); }); }
      else parts.push(geoTeil(eg, new T.Matrix4().makeRotationZ(k / S.n * PI * 2 + 0.2)));
    }
    eg.dispose();
    var lipG = new T.TorusGeometry(rr - 0.004, 0.012, 8, 56); lipG.translate(0, 0, zf + 0.002); parts.push(lipG);
    var ring2 = new T.TorusGeometry(rr * 0.6, 0.007, 6, 40); ring2.translate(0, 0, zf - dish * 0.3); if (S.form === "d") parts.push(ring2); else ring2.dispose();
    var nabe = new T.CylinderGeometry(rh * 1.05, rh * 1.15, 0.03, 24); nabe.rotateX(PI / 2); nabe.translate(0, 0, zf - dish + 0.012); parts.push(nabe);
    if (S.center) { var cn = new T.CylinderGeometry(rh * 0.95, rh * 0.95, 0.034, 6); cn.rotateX(PI / 2); cn.translate(0, 0, zf - dish + 0.03); parts.push(cn); }
    else if (S.form !== "s" && S.form !== "d" || st === 0) {
      for (k = 0; k < 5; k++) { var a5 = k / 5 * PI * 2, sch = new T.CylinderGeometry(0.011, 0.011, 0.02, 8); sch.rotateX(PI / 2); sch.translate(Math.cos(a5) * rh * 1.5, Math.sin(a5) * rh * 1.5, zf - dish + 0.02); parts.push(sch); }
    }
    g.add(new T.Mesh(verschmelze(parts), fm));
    // Rad innen: dunkles Felgenbett, Bremsscheibe, Bremssattel
    var dm = new T.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.6, metalness: 0.6 });
    var bett = new T.CylinderGeometry(rr - 0.012, rr - 0.012, tw * 0.9, 40, 1, true); bett.rotateX(PI / 2);
    var platte = new T.CircleGeometry(rr - 0.012, 40); platte.translate(0, 0, zf - 0.17);
    g.add(new T.Mesh(verschmelze([bett, platte]), dm));
    var rd = rr * (sport ? 0.86 : 0.8), scheibe = new T.CylinderGeometry(rd, rd, 0.028, 44); scheibe.rotateX(PI / 2); scheibe.translate(0, 0, zf - 0.105);
    var topf = new T.CylinderGeometry(rd * 0.42, rd * 0.42, 0.07, 24); topf.rotateX(PI / 2); topf.translate(0, 0, zf - 0.125);
    g.add(new T.Mesh(verschmelze([scheibe, topf]), new T.MeshStandardMaterial({ color: sport ? 0x3d4046 : 0x8f959e, metalness: 0.85, roughness: 0.4 })));
    var cs = new T.Shape(); cs.absarc(0, 0, rd * 1.04, 0.35, 1.2, false); cs.absarc(0, 0, rd * 0.6, 1.2, 0.35, true); cs.closePath();
    var cg = new T.ExtrudeGeometry(cs, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 }); cg.translate(0, 0, zf - 0.105 - 0.038);
    var cc = st === 4 ? 0xe0a812 : (st === 0 && !sport ? 0x777d86 : 0xc9141c);
    g.add(new T.Mesh(cg, new T.MeshStandardMaterial({ color: cc, roughness: 0.38, metalness: 0.3 })));
    g.userData.rr = rr;
    return g;
  }

  /* ---------- Spoiler, Bodykit, Auspuff, Motorhaube ---------- */
  var PROFIL_ENTE = [[-0.02, -0.01], [0.17, 0.0], [0.2, 0.045], [0.185, 0.052], [0.05, 0.022], [-0.02, 0.012]];
  var PROFIL_STUETZE = [[0, 0], [0.05, -0.012], [0.12, -0.012], [0.15, 0], [0.12, 0.012], [0.05, 0.012]];
  function spoilerBauen(g, P, F, n, lack, carbon) {
    if (!n) return;
    var hl = F.hl, zi, st, wm;
    if (n === 1) { // Entenbürzel: folgt der Heckklappe
      var xs = -hl + 0.22, zz = F.hwf(xs) * 0.78; st = [];
      for (zi = -8; zi <= 8; zi++) { var z = zi / 8 * zz, sc = 1 - 0.65 * Math.pow(abs(zi) / 8, 6); st.push(ebene([xs, F.surfY(xs, z) - 0.014, z], [-1, 0, 0], [0, 1, 0], sc)); }
      g.add(strang(PROFIL_ENTE, st, lack)); return;
    }
    var al = [0, 0.17, 0.16, 0.14, 0.14][n], c = [0, 0, 0.3, 0.34, 0.36][n], hh = [0, 0, 0.13, 0.17, 0.27][n];
    var xw = P.wingX + 0.02, span = F.hwf(xw) * 2 * [0, 0, 0.88, 0.97, 1.0][n], ya = 0;
    for (zi = -3; zi <= 3; zi++) ya = max(ya, F.surfY(xw, zi / 3 * span * 0.3));
    var yw = ya + hh, ca = Math.cos(al), sa = Math.sin(al), u = [-ca, sa, 0], v = [sa, ca, 0];
    var main = strang(fluegelProfil(c, 0.085, -0.02), [ebene([xw + c * 0.5, yw, -span / 2], u, v, 1), ebene([xw + c * 0.5, yw, span / 2], u, v, 1)], carbon); g.add(main);
    if (n === 4) {
      var al2 = al + 0.45, c2 = 0.2; var u2 = [-Math.cos(al2), Math.sin(al2), 0], v2 = [Math.sin(al2), Math.cos(al2), 0];
      g.add(strang(fluegelProfil(c2, 0.07, -0.02), [ebene([xw + c * 0.5 - c * 0.74, yw + 0.08, -span / 2], u2, v2, 1), ebene([xw + c * 0.5 - c * 0.74, yw + 0.08, span / 2], u2, v2, 1)], carbon));
    }
    [-1, 1].forEach(function (sg) { // Streben
      var zs = sg * span * (n === 2 ? 0.3 : 0.26), y0 = F.surfY(xw + 0.04, zs) - 0.03, top = yw - (n >= 3 ? 0.0 : 0.02);
      var xs0 = xw + 0.05;
      g.add(strang(PROFIL_STUETZE, [ebene([xs0 - 0.06, y0, zs], [1, 0, 0], [0, 0, 1], n >= 3 ? 1.5 : 1.2), ebene([xs0 - 0.06 - (n >= 3 ? 0.02 : 0), (y0 + top) / 2, zs], [1, 0, 0], [0, 0, 1], n >= 3 ? 1.5 : 1.2), ebene([xs0 - 0.08 - (n >= 3 ? 0.02 : 0), top, zs], [1, 0, 0], [0, 0, 1], n >= 3 ? 1.5 : 1.2)], carbon));
      if (n >= 3) { // Endplatte in Wagenfarbe
        var ep = new T.Mesh(new T.BoxGeometry(c + 0.02, (n === 4 ? 0.2 : 0.12), 0.01), lack); ep.position.set(xw + c * 0.5 - 0.06, yw + (n === 4 ? 0.03 : 0.0), sg * (span / 2 + 0.005)); ep.rotation.z = al; g.add(ep);
      }
    });
  }
  function bodykitBauen(g, P, F, n, carbon) {
    if (!n) return;
    var hl = F.hl, i, st, ylip = F.yBot(hl - 0.3) + 0.012, z, steps = 14;
    // Frontlippe: dünne Schneide, die dem Bug folgt
    st = []; var zr = F.hwf(hl - 0.25) * 0.92, pts = [];
    for (i = -steps; i <= steps; i++) { z = i / steps * zr; var xe = F.endX(ylip + 0.035, z, 1); pts.push([xe, z]); }
    for (i = 0; i < pts.length; i++) {
      var a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)], nx = (b[1] - a[1]), nz = -(b[0] - a[0]), l = sqrt(nx * nx + nz * nz) || 1; nx /= l; nz /= l;
      if (nx < 0) { nx = -nx; nz = -nz; }
      st.push(ebene([pts[i][0] - nx * 0.03, ylip, pts[i][1] - nz * 0.03], [nx, 0, nz], [0, 1, 0], 1));
    }
    g.add(strang([[-0.01, 0.0], [0.1, -0.006], [0.115, 0.002], [0.1, 0.012], [-0.01, 0.034]], st, carbon));
    if (n < 2) return;
    // Seitenschweller zwischen den Radkästen
    var xa = P.xr + P.Rr + P.gap + 0.06, xb = P.xf - P.R - P.gap - 0.06; st = [];
    for (i = 0; i <= 16; i++) { var x = xa + (xb - xa) * i / 16, ys = F.yBot(x) + 0.075; st.push(ebene([x, ys, F.wandZ(x, ys + 0.02) - 0.01], [0, 0, 1], [0, 1, 0], 1 - 0.8 * Math.pow(abs(i / 8 - 1), 8))); }
    [1, -1].forEach(function (sg) {
      var st2 = st.map(function (q) { return ebene([q.o[0], q.o[1], sg * q.o[2]], [0, 0, sg], q.v, q.s); });
      g.add(strang([[-0.01, -0.05], [0.04, -0.058], [0.052, -0.04], [0.046, 0.025], [-0.01, 0.045]], st2, carbon));
    });
    if (n < 3) return;
    // Diffusor mit Finnen
    var yd = F.yBot(-hl + 0.4) + 0.012, zd = F.hwf(-hl + 0.3) * 0.78; st = [];
    for (i = -8; i <= 8; i++) { z = i / 8 * zd; var xe2 = F.endX(yd + 0.06, z, -1); st.push(ebene([xe2 + 0.12, yd, z], [-1, 0.0, 0], [0, 1, 0], 1 - 0.5 * Math.pow(abs(i) / 8, 6))); }
    g.add(strang([[0, 0], [0.1, 0.0], [0.33, 0.05], [0.335, 0.062], [0.0, 0.03]], st, carbon));
    for (i = -2; i <= 2; i++) { var fz = i / 2 * zd * 0.8, xf2 = F.endX(yd + 0.06, fz, -1), fin = new T.Mesh(new T.BoxGeometry(0.3, 0.07, 0.012), carbon); fin.position.set(xf2 + 0.12 - 0.17, yd + 0.04, fz); fin.rotation.z = -0.15; g.add(fin); }
  }
  function auspuffBauen(g, P, F, n, chrom, titan, dunkel) {
    var hl = F.hl, a0 = n === 0 ? (P.auspuff0 || "eins") : "", hw = F.hwf(-hl + 0.3), yb = F.yBot(-hl + 0.1), yt = F.yTop(-hl + 0.1);
    if (a0 === "kein") return;
    var mitte = a0 === "mitte2" || a0 === "mitte4", klein = n === 0 && a0 === "eins";
    var zs = n === 1 ? [0.42] : n === 2 ? [-0.42, 0.42] : n === 3 ? [-0.58, -0.28, 0.28, 0.58] : a0 === "zwei" ? [-0.44, 0.44] : a0 === "vier" ? [-0.6, -0.4, 0.4, 0.6] : a0 === "mitte2" ? [-0.07, 0.07] : a0 === "mitte4" ? [-0.05, 0.05, -0.05, 0.05] : [0.4];
    var r = n === 3 ? 0.052 : n > 0 ? 0.05 : klein ? 0.032 : a0 === "mitte4" ? 0.036 : 0.044, y0 = mitte ? yb + (yt - yb) * 0.5 : yb + (klein ? 0.05 : 0.09);
    var L = klein ? 0.1 : 0.16, pro = klein ? 0.015 : 0.04;
    zs.forEach(function (zf, zi) {
      var z = mitte ? zf * 2.2 : zf * hw, y = a0 === "mitte4" ? y0 + (zi < 2 ? 0.045 : -0.045) : y0, xe = F.endX(y, z, -1), mat = klein ? dunkel : n === 3 ? titan : chrom;
      var rohr = new T.CylinderGeometry(r, r * 0.96, L, 24, 1, true); rohr.rotateZ(PI / 2);
      var m = new T.Mesh(rohr, mat); m.material.side = T.DoubleSide; m.position.set(xe - pro + L / 2, y, z); g.add(m);
      var tief = new T.Mesh(new T.CircleGeometry(r * 0.94, 20), new T.MeshBasicMaterial({ color: 0x020203 })); tief.rotation.y = -PI / 2; tief.position.set(xe - pro + L * 0.6, y, z); g.add(tief);
      var rim = new T.Mesh(new T.TorusGeometry(r, 0.006, 6, 24), mat); rim.rotation.y = PI / 2; rim.position.set(xe - pro, y, z); g.add(rim);
    });
  }
  function haubeBauen(g, P, F, n, carbon, dunkel, lack) {
    if (n < 2 || !P.hood) return;
    var hd = P.hood, xm = (hd.x0 + hd.x1) / 2, hz = hd.hz, i, st;
    if (n >= 2) { // zwei Lüftungsschlitze
      [-1, 1].forEach(function (sg) {
        var x = hd.x0 + (hd.x1 - hd.x0) * 0.58, z = sg * hz * 0.58, y = F.surfY(x, z);
        var sl = new T.Mesh(new T.BoxGeometry(0.34, 0.012, 0.075), dunkel); sl.position.set(x, y + 0.002, z); sl.rotation.z = F.surfY(x - 0.15, z) < F.surfY(x + 0.15, z) ? -0.1 : 0.1; sl.rotation.y = sg * -0.12; g.add(sl);
        for (var k = 0; k < 4; k++) { var lm = new T.Mesh(new T.BoxGeometry(0.02, 0.014, 0.07), carbon); lm.position.set(x - 0.11 + k * 0.075, y + 0.006, z); lm.rotation.copy(sl.rotation); g.add(lm); }
      });
    }
    if (n >= 3) { // Lufthutze
      var xs = hd.x0 + (hd.x1 - hd.x0) * 0.36, zz = 0.17; st = [];
      for (i = -4; i <= 4; i++) { var z2 = i / 4 * zz; st.push(ebene([xs, F.surfY(xs, z2) - 0.01, z2], [1, 0, 0], [0, 1, 0], 1 - 0.3 * Math.pow(abs(i) / 4, 4))); }
      var sc = strang([[-0.2, 0.0], [0.2, 0.0], [0.22, 0.03], [0.1, 0.075], [-0.04, 0.08], [-0.16, 0.05]], st, carbon);
      sc.position.y = 0; g.add(sc);
      var inl = new T.Mesh(new T.PlaneGeometry(0.28, 0.05), dunkel); inl.rotation.y = PI / 2; inl.position.set(xs + 0.2, F.surfY(xs + 0.2, 0) + 0.03, 0); g.add(inl);
    }
    if (n >= 4) { // Carbon-Streifen auf der Haube
      [-1, 1].forEach(function (sg) {
        st = []; for (i = 0; i <= 14; i++) { var xx = hd.x0 + 0.1 + (hd.x1 - hd.x0 - 0.2) * i / 14, zz2 = sg * hz * 0.28; st.push(ebene([xx, F.surfY(xx, zz2) - 0.004, zz2], [0, 0, 1], [0, 1, 0], 1)); }
        g.add(strang([[-0.03, -0.01], [0.03, -0.01], [0.03, 0.006], [-0.03, 0.006]], st, carbon));
      });
    }
    if (n >= 5) { // Haubenverschlüsse
      var chrom = new T.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 1, roughness: 0.12 });
      [[hd.x0 + 0.14, 0.45], [hd.x0 + 0.14, -0.45], [hd.x1 - 0.18, 0.4], [hd.x1 - 0.18, -0.4]].forEach(function (q) {
        var z3 = q[1] * hz, pn = new T.Mesh(new T.CylinderGeometry(0.014, 0.014, 0.02, 12), chrom); pn.position.set(q[0], F.surfY(q[0], z3) + 0.006, z3); g.add(pn);
      });
    }
  }
  function spiegelBauen(g, P, F, lack, dunkel) {
    var m = P.mirror; if (!m) return;
    [1, -1].forEach(function (sg) {
      var zw = F.wandZ(m.x, m.yw != null ? m.yw : m.y - 0.07), gr = new T.Group();
      if (zw < 0.3) return;
      var h = new T.Mesh(new T.SphereGeometry(1, 18, 12), lack); h.scale.set(0.088, 0.052, 0.078); gr.add(h);
      var fl = new T.Mesh(new T.CircleGeometry(1, 20), dunkel); fl.scale.set(0.05, 0.03, 1); fl.rotation.y = -PI / 2 + 0.12; fl.position.set(-0.06, 0, 0.004); gr.add(fl);
      var arm = new T.Mesh(new T.BoxGeometry(0.06, 0.024, 0.09), dunkel); arm.position.set(0.012, -0.034, -0.06); gr.add(arm);
      gr.position.set(m.x - 0.02, m.y - 0.02, sg * (zw + 0.105)); gr.scale.z = sg; g.add(gr);
    });
  }
  function griffe(g, P, F, lack, dunkel) {
    if (P.nogriff) return;
    [P.door, P.door2].forEach(function (d, di) {
      if (!d) return;
      var x = d.x0 + (di === 0 && P.door2 ? 0.2 : 0.16), y = d.y1 - 0.16;
      [1, -1].forEach(function (sg) {
        var z = F.wandZ(x, y);
        var gg = new T.Mesh(new T.BoxGeometry(0.15, 0.026, 0.02), lack); gg.position.set(x, y, sg * (z + 0.004)); g.add(gg);
        var fugeG = new T.Mesh(new T.BoxGeometry(0.16, 0.006, 0.004), dunkel); fugeG.position.set(x, y - 0.018, sg * (z + 0.001)); g.add(fugeG);
      });
    });
  }
  function innenraum(g, P, F, dunkel) {
    var O = P.offen, m = P._m || {}, sitz = new T.MeshStandardMaterial({ color: P.sport >= 2 ? 0x1b1c20 : 0x5a3a26, roughness: 0.75, metalness: 0.05 }), i;
    var hw = O.hz / 0.74, zS = hw * 0.36, xS = O.xc - O.hx * 0.25, yB = O.rand - 0.38;
    for (i = -1; i <= 1; i += 2) {
      var kissen = new T.Mesh(new T.BoxGeometry(0.44, 0.09, 0.42), sitz); kissen.position.set(xS + 0.1, yB - 0.02, i * zS); g.add(kissen);
      var lehne = new T.Mesh(new T.BoxGeometry(0.09, 0.46, 0.42), sitz); lehne.position.set(xS - 0.13, yB + 0.2, i * zS); lehne.rotation.z = 0.22; g.add(lehne);
      var kopf = new T.Mesh(new T.BoxGeometry(0.07, 0.13, 0.24), sitz); kopf.position.set(xS - 0.2, yB + 0.48, i * zS); kopf.rotation.z = 0.22; g.add(kopf);
    }
    var lenk = new T.Mesh(new T.TorusGeometry(0.17, 0.018, 8, 28), dunkel); lenk.position.set((m.wsX || O.xc + O.hx) - 0.42, O.rand - 0.04, zS); lenk.rotation.y = PI / 2; lenk.rotation.x = 0.35; g.add(lenk);
    var brett = new T.Mesh(new T.BoxGeometry(0.3, 0.18, hw * 1.45), dunkel); brett.position.set((m.wsX || O.xc + O.hx) - 0.22, O.rand - 0.1, 0); g.add(brett);
  }
  function plakette(g, F, dir, y, mat) {
    var h0 = 0.05, x1 = F.endX(y - h0, 0, dir), x2 = F.endX(y + h0, 0, dir), xm = F.endX(y, 0, dir), kk = -(x2 - x1) / (2 * h0);
    var nx = dir, ny = -(x2 - x1) / (2 * h0) * dir, l = sqrt(nx * nx + ny * ny), n = new T.Vector3(nx / l, ny / l, 0);
    var right = new T.Vector3(0, 1, 0).cross(n).normalize(), up = new T.Vector3().crossVectors(n, right);
    var m = new T.Mesh(new T.PlaneGeometry(0.34, 0.085), mat), mt = new T.Matrix4().makeBasis(right, up, n);
    m.quaternion.setFromRotationMatrix(mt); m.position.set(xm + n.x * 0.004, y + n.y * 0.004, 0); g.add(m);
    var rahmen = new T.Mesh(new T.BoxGeometry(0.012, 0.095, 0.35), new T.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5 })); rahmen.position.set(xm - n.x * 0.002, y, 0); rahmen.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(n, up, right.clone().negate())); g.add(rahmen);
  }
  function reling(g, P, F, dunkel) {
    var cb = P.cab; if (!cb) return;
    [1, -1].forEach(function (sg) {
      var st = [], xa = cb.rx1 + 0.12, xb = cb.wx1 - 0.08, i;
      for (i = 0; i <= 14; i++) { var x = xa + (xb - xa) * i / 14, z = sg * (cb.hwR - 0.05); st.push(ebene([x, F.surfY(x, z) + 0.004, z], [0, 0, 1], [0, 1, 0], 1)); }
      g.add(strang([[-0.014, 0.0], [0.014, 0.0], [0.016, 0.022], [0.0, 0.03], [-0.016, 0.022]], st, dunkel));
    });
  }
  /* ---------- Zusammenbau: Karosserie + Räder + Tuning ---------- */
  var QUAL = 0.04;
  function tiefe(P, st) { st = st | 0; return max(0, P.gap - 0.012) * [0, 0.35, 0.7, 1][st > 3 ? 3 : st < 0 ? 0 : st]; }
  function zusammenbau(spec, E) {
    var P = E.P, F = E.F, root = new T.Group(), vis = new T.Group(), karo = new T.Group(), arch = spec.arch;
    var sport = P.sport != null ? P.sport > 0 : (arch === "super" || arch === "hyper" || arch === "sport" || arch === "proto"), suv = P.suv != null ? !!P.suv : arch === "suv";
    var archR = suv ? "suv" : sport ? "sport" : arch;
    var d = tiefe(P, spec.fahrwerk);
    karo.position.y = -d;
    var lack = lackMaterial(spec.farbe, spec.lack, { carbonHaube: (spec.motor | 0) >= 5, E: E, horse: !!spec.horse }), lackE = lackEinfach(spec.farbe, spec.lack), carbon = carbonMat();
    var dunkel = new T.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.55, metalness: 0.4 });
    var chrom = new T.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 1, roughness: 0.08 });
    var titan = new T.MeshStandardMaterial({ color: 0x7a86a0, metalness: 1, roughness: 0.22, emissive: 0x16306a, emissiveIntensity: 0.55 });
    karo.add(new T.Mesh(E.geo, lack));
    spiegelBauen(karo, P, F, lackE, dunkel);
    griffe(karo, P, F, lackE, dunkel);
    spoilerBauen(karo, P, F, P.stockWing ? max(spec.spoiler | 0, 3) : max(spec.spoiler | 0, spec.wing0 | 0, P.fluegel | 0), lackE, carbon);
    bodykitBauen(karo, P, F, spec.bodykit | 0, carbon);
    auspuffBauen(karo, P, F, spec.auspuff | 0, chrom, titan, dunkel);
    haubeBauen(karo, P, F, spec.motor | 0, carbon, dunkel, lackE);
    var hl = F.hl, ty = F.yTop(-hl + 0.1), by = F.yBot(-hl + 0.1);
    if (!sport) plakette(karo, F, 1, F.yBot(hl - 0.2) + (suv ? 0.3 : 0.26), plattenMat());
    plakette(karo, F, -1, by + (ty - by) * (P.sport >= 2 ? 0.26 : 0.32) + 0.02, plattenMat());
    if (P.offen) innenraum(karo, P, F, dunkel);
    if (P.rails) reling(karo, P, F, dunkel);
    vis.add(karo);
    // Räder (vorne und hinten haben verschiedene Maße)
    var st = spec.felgen | 0, variant = spec.variant | 0, rv = radBauen(P, F.wheels[0], st, variant, archR), rh = radBauen(P, F.wheels[1], st, variant, archR), reifen = [];
    if (P.ersatzrad) { var er = rh.clone(), yE = (P._m ? P._m.clear + P._m.beltR : 1.6) / 2 + 0.12; er.rotation.y = -PI / 2; er.position.set(F.endX(yE, 0, -1) - (F.wheels[1].tw / 2 + 0.02), yE, 0); karo.add(er); }
    F.wheels.forEach(function (w, wi) {
      [1, -1].forEach(function (sg) { var r = (wi === 0 ? rv : rh).clone(); r.position.set(w.x, w.R, sg * w.zc); if (sg < 0) r.rotation.y = PI; vis.add(r); reifen.push(r); });
    });
    root.add(vis);
    if (spec.neon) {
      var nc = new T.Color(spec.neon), ng = new T.Group();
      var gl = new T.Mesh(new T.PlaneGeometry(P.L + 2.4, P.W + 2.0), new T.MeshBasicMaterial({ map: glowTex(), color: nc, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false }));
      gl.rotation.x = -PI / 2; gl.position.y = 0.014; ng.add(gl);
      var nm = new T.MeshBasicMaterial({ color: nc }), hw = P.W / 2 - 0.22, hx = P.L / 2 - 0.55;
      [-1, 1].forEach(function (sg) {
        var a = new T.Mesh(new T.BoxGeometry(P.L - 1.1, 0.022, 0.022), nm); a.position.set(0, 0.07, sg * hw); ng.add(a);
        var b = new T.Mesh(new T.BoxGeometry(0.022, 0.022, P.W - 0.45), nm); b.position.set(sg * hx, 0.07, 0); ng.add(b);
      });
      var nl = new T.PointLight(nc, 2.6, 5.5, 1.6); nl.position.set(0, 0.22, 0); ng.add(nl);
      root.add(ng);
    }
    root.userData = { P: { L: P.L, W: P.W + (P.wide ? 2 * P.wideD : 0), roof: P.cab ? P.cab.roof : P.H, wb: P.xf - P.xr, wr: P.R, xf: P.xf, xr: P.xr }, vis: vis };
    return root;
  }
  function bauen(spec, fertig, h) {
    var arch = TYPEN[spec.arch] ? spec.arch : "sedan", P0 = TYPEN[arch], id = "typ:" + arch, E0 = null;
    if (spec.name) { try { E0 = entwurf(spec.name, spec.klasse); } catch (e) { E0 = null; if (window.console) console.warn("Entwurf fehlgeschlagen", spec.name, e); } }
    if (E0) { P0 = E0.P; id = E0.id; }
    var sp = {}, k; for (k in spec) sp[k] = spec[k]; sp.arch = arch;
    koerper(P0, id, (sp.bodykit | 0) >= 4, h || (window.AutoBau && window.AutoBau.qualitaet) || QUAL, function (E) {
      var g = null, fehler = null;
      try { g = zusammenbau(sp, E); } catch (e) { fehler = e; }
      fertig(g, fehler);
    });
  }

  /* ---------- Studio: Licht-Umgebung, Boden, Kamera ---------- */
  var ENV = null;
  function umgebung() { // Hallenhimmel mit hellen Lichtboxen (HDR), damit der Lack schön spiegelt
    if (ENV) return ENV;
    var w = 512, hh = 256, d = new Uint16Array(w * hh * 4), H = T.DataUtils.toHalfFloat, x, y, l;
    var L = [[20, 160, 62, 78, 5, [1, 1, 1]], [200, 330, 8, 22, 5, [1, 0.98, 0.95]], [30, 150, 5, 18, 4.5, [0.88, 0.94, 1]], [170, 200, 5, 40, 3.2, [0.75, 0.9, 1]], [330, 360, 5, 30, 2.6, [1, 0.94, 0.9]], [0, 40, 5, 30, 2.2, [0.8, 0.92, 1]]];
    for (y = 0; y < hh; y++) {
      var el = (y + 0.5) / hh * 180 - 90;
      for (x = 0; x < w; x++) {
        var az = (x + 0.5) / w * 360, t = Math.max(0, el) / 90, rgb;
        if (el < 0) rgb = [0.01, 0.012, 0.02]; else { var kk = Math.pow(t, 0.6); rgb = [0.03 + 0.13 * kk, 0.045 + 0.19 * kk, 0.07 + 0.3 * kk]; }
        for (l = 0; l < L.length; l++) {
          var q = L[l];
          if (az >= q[0] && az <= q[1] && el >= q[2] && el <= q[3]) { var fe = Math.min(1, Math.min(az - q[0], q[1] - az) / 6, Math.min(el - q[2], q[3] - el) / 3); rgb = [rgb[0] + q[4] * q[5][0] * fe, rgb[1] + q[4] * q[5][1] * fe, rgb[2] + q[4] * q[5][2] * fe]; }
        }
        var i = (y * w + x) * 4; d[i] = H(rgb[0]); d[i + 1] = H(rgb[1]); d[i + 2] = H(rgb[2]); d[i + 3] = H(1);
      }
    }
    var tx = new T.DataTexture(d, w, hh, T.RGBAFormat, T.HalfFloatType);
    tx.mapping = T.EquirectangularReflectionMapping; tx.minFilter = T.LinearFilter; tx.magFilter = T.LinearFilter; tx.needsUpdate = true; tx.userData.keep = true;
    ENV = tx; return tx;
  }
  function podest() {
    var c = document.createElement("canvas"); c.width = c.height = 512; var x = c.getContext("2d");
    var g = x.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, "rgba(9,14,26,.55)"); g.addColorStop(0.4, "rgba(9,14,26,.62)"); g.addColorStop(0.7, "rgba(7,11,20,.9)"); g.addColorStop(1, "rgba(7,11,20,1)");
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = "rgba(54,224,255,.6)"; x.lineWidth = 3;
    [196, 228, 248].forEach(function (r, i) { x.globalAlpha = i === 0 ? 0.8 : 0.35; x.beginPath(); x.arc(256, 256, r, 0, 7); x.stroke(); });
    x.globalAlpha = 0.1; x.lineWidth = 1; for (var i = -256; i <= 256; i += 32) { x.beginPath(); x.moveTo(256 + i, 0); x.lineTo(256 + i, 512); x.moveTo(0, 256 + i); x.lineTo(512, 256 + i); x.stroke(); }
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }
  function Buehne(canvas) {
    var self = this;
    this.r = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!(window.AutoBau && window.AutoBau.testModus) });
    this.pr = Math.min(window.devicePixelRatio || 1, 2); this.r.setPixelRatio(this.pr);
    this.r.outputColorSpace = T.SRGBColorSpace; this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.0;
    this.s = new T.Scene(); this.s.environment = umgebung();
    this.k = new T.PerspectiveCamera(34, 1, 0.1, 80);
    this.s.add(new T.HemisphereLight(0x9bbcff, 0x0a0d14, 0.35));
    var key = new T.DirectionalLight(0xffffff, 1.6); key.position.set(4, 7, 5); this.s.add(key);
    var rim1 = new T.DirectionalLight(0xbfe8ff, 1.0); rim1.position.set(-6, 3, -4); this.s.add(rim1);
    var rim2 = new T.DirectionalLight(0xffe6d6, 0.7); rim2.position.set(5, 2.5, -5); this.s.add(rim2);
    var bod = new T.Mesh(new T.CircleGeometry(7, 72), new T.MeshBasicMaterial({ map: podest(), transparent: true, depthWrite: false }));
    bod.rotation.x = -PI / 2; bod.renderOrder = 1; this.s.add(bod); this.boden = bod;
    var schatten = new T.Mesh(new T.PlaneGeometry(7.2, 4), new T.MeshBasicMaterial({ map: glowTex(), color: 0x000000, transparent: true, opacity: 0.8, depthWrite: false }));
    schatten.rotation.x = -PI / 2; schatten.position.y = 0.008; schatten.renderOrder = 2; this.s.add(schatten); this.schatten = schatten;
    this.auto = null; this.spiegel = null;
    this.ziel = new T.Vector3(0, 0.5, 0); this.zielW = this.ziel.clone();
    this.yaw = 0.7; this.pitch = 0.2; this.dist = 7.2; this.yawW = 0.7; this.pitchW = 0.2; this.distW = 7.2;
    this.still = 0; this.laeuft = false; this.aktiv = new Map(); this.pinch = 0; this.ema = 16; this.zaehl = 0; this.stufe = 0; this.adaptiv = !window.__AB_NOADAPT;
    canvas.addEventListener("pointerdown", function (e) { canvas.setPointerCapture(e.pointerId); self.aktiv.set(e.pointerId, [e.clientX, e.clientY]); self.still = 0; self.pinch = 0; });
    canvas.addEventListener("pointermove", function (e) {
      var p = self.aktiv.get(e.pointerId); if (!p) return;
      var dx = e.clientX - p[0], dy = e.clientY - p[1]; self.aktiv.set(e.pointerId, [e.clientX, e.clientY]); self.still = 0;
      if (self.aktiv.size === 2) {
        var pts = Array.from(self.aktiv.values()), dd = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        if (self.pinch) self.distW = Math.max(3.2, Math.min(12, self.distW * (self.pinch / dd))); self.pinch = dd; return;
      }
      self.yawW -= dx * 0.008; self.yaw = self.yawW; self.pitchW = Math.max(0.03, Math.min(0.9, self.pitchW + dy * 0.004));
    });
    var weg = function (e) { self.aktiv.delete(e.pointerId); self.pinch = 0; };
    canvas.addEventListener("pointerup", weg); canvas.addEventListener("pointercancel", weg);
    canvas.addEventListener("wheel", function (e) { e.preventDefault(); self.distW = Math.max(3.2, Math.min(12, self.distW * (1 + e.deltaY * 0.001))); }, { passive: false });
    canvas.style.touchAction = "none";
  }
  Buehne.prototype.groesse = function () {
    var c = this.r.domElement, w = c.clientWidth || 300, h = c.clientHeight || 300;
    if (this._w === w && this._h === h) return; this._w = w; this._h = h;
    this.r.setSize(w, h, false); this.k.aspect = w / h; this.k.updateProjectionMatrix();
    this.kameraPassen();
  };
  Buehne.prototype.kameraPassen = function () {
    var P = this.auto && this.auto.userData.P; if (!P) return;
    var tf = Math.tan(this.k.fov * PI / 360), asp = Math.max(0.5, this.k.aspect);
    var breit = (P.L * 0.84 + P.W * 0.55) / 2, hoch = (P.roof + 0.95) / 2;
    this.grundDist = Math.max(4.4, Math.max(breit / (tf * Math.min(asp, 2.4) * 0.93), hoch / (tf * 0.92)));
    if (!this.distGesetzt) { this.distW = this.dist = this.grundDist; this.distGesetzt = true; }
  };
  function freiMachen(o) {
    o.traverse(function (n) {
      if (n.geometry && !(n.geometry.userData && n.geometry.userData.keep)) n.geometry.dispose();
      if (n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(function (m) { if (m.userData && m.userData.keep) return; if (m.map && !(m.map.userData && m.map.userData.keep) && m.map.dispose) m.map.dispose(); m.dispose(); });
    });
  }
  Buehne.prototype.freigeben = function () {
    if (this.spiegel) { this.s.remove(this.spiegel); this.spiegel = null; }
    if (!this.auto) return;
    this.s.remove(this.auto); freiMachen(this.auto); this.auto = null;
  };
  Buehne.prototype.setAuto = function (neu) {
    this.freigeben(); this.auto = neu; this.s.add(neu);
    var sp = neu.userData.vis.clone(true); sp.scale.y = -1; sp.visible = this.stufe < 1; this.spiegel = sp; this.s.add(sp);
    this.kameraPassen();
    this.schatten.scale.set(neu.userData.P.L / 4.6, neu.userData.P.W / 2, 1);
  };
  Buehne.prototype.kamera = function (art) {
    var P = this.auto.userData.P, g = this.grundDist || 7, y = 0.5;
    if (art === "front") { this.yawW = PI / 2; this.pitchW = 0.1; this.distW = g * 0.9; this.zielW.set(0, y, 0); }
    else if (art === "seite") { this.yawW = 0; this.pitchW = 0.05; this.distW = g * 1.1; this.zielW.set(0, y, 0); }
    else if (art === "heck") { this.yawW = -PI / 2; this.pitchW = 0.1; this.distW = g * 0.9; this.zielW.set(0, y, 0); }
    else if (art === "rad") { this.yawW = 0.25; this.pitchW = 0.08; this.distW = Math.max(3.9, g * 0.5); this.zielW.set(P.xf, P.wr * 1.0, P.W * 0.42); }
    else { this.yawW = 0.7; this.pitchW = 0.2; this.distW = g; this.zielW.set(0, y, 0); }
    this.still = -120;
  };
  Buehne.prototype.zeichnen = function () {
    var cp = Math.cos(this.pitch), x = Math.sin(this.yaw) * cp * this.dist, y = Math.sin(this.pitch) * this.dist + 0.2, z = Math.cos(this.yaw) * cp * this.dist;
    this.k.position.set(this.ziel.x + x, Math.max(0.12, this.ziel.y + y), this.ziel.z + z); this.k.lookAt(this.ziel);
    this.r.render(this.s, this.k);
  };
  Buehne.prototype.start = function () {
    if (this.laeuft) return; this.laeuft = true; var self = this, t0 = (window.performance || Date).now();
    (function ticke() {
      if (!self.laeuft) return; requestAnimationFrame(ticke);
      if (document.hidden) { t0 = (window.performance || Date).now(); return; }
      self.groesse();
      var a = 0.12;
      if (self.aktiv.size === 0 && ++self.still > 150) self.yawW += 0.004;
      self.yaw += (self.yawW - self.yaw) * a; self.pitch += (self.pitchW - self.pitch) * a; self.dist += (self.distW - self.dist) * a; self.ziel.lerp(self.zielW, a);
      self.zeichnen();
      // Zu langsam? Erst die Spiegelung weglassen, dann etwas gröber rendern.
      var t1 = (window.performance || Date).now(), dt = t1 - t0; t0 = t1;
      if (dt < 400) { self.ema = self.ema * 0.92 + dt * 0.08; self.zaehl++; }
      if (self.adaptiv && self.zaehl > 45 && self.ema > 40 && self.stufe < 2) {
        self.stufe++; self.zaehl = 0; self.ema = 16;
        if (self.stufe === 1) { if (self.spiegel) self.spiegel.visible = false; }
        else { self.pr = Math.max(1, self.pr * 0.75); self.r.setPixelRatio(self.pr); self._w = 0; }
      }
    })();
  };
  Buehne.prototype.stop = function () { this.laeuft = false; };
  Buehne.prototype.weg = function () { this.stop(); try { this.freigeben(); this.r.dispose(); if (this.r.forceContextLoss) this.r.forceContextLoss(); } catch (e) {} };

  window.AutoBau = {
    init: function (THREE) { T = THREE; },
    TYPEN: TYPEN, entwurf: entwurf, koerper: koerper, lackMaterial: lackMaterial, bauen: bauen, Buehne: Buehne, umgebung: umgebung, qualitaet: QUAL,
    freimachen: freiMachen, fuerThree: function () { return T; },
    _intern: { smin: smin, smax: smax, lut: lut, rr: rr, box3: box3, ell: ell, feldBauen: feldBauen, netz: netz }
  };
})();
