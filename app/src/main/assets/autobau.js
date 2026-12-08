/* THEBot Autobau: baut aus ein paar Zahlen ein glattes 3D-Auto (Three.js).
   Die Karosserie ist ein mathematisches Formfeld (Abstand zur Oberfläche), aus dem ein Netz gezogen wird:
   so entstehen runde Flächen, echte Radkästen, Lufteinlässe und weiche Übergänge wie bei einem echten Auto.
   Fenster, Lichter, Türfugen und dunkle Teile sind Masken, die der Shader scharf zeichnet.
   Alle Autos sind frei erfunden und nur nach Klasse gebaut (Hypercar, Sportwagen, Limousine, SUV, ...), keine Nachbauten echter Modelle. */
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
      top: [[-2.375, 0.72], [-2.25, 0.82], [-1.9, 0.88], [-1.3, 0.88], [-0.7, 0.82], [-0.1, 0.74], [0.5, 0.68], [1.0, 0.64], [1.6, 0.56], [2.0, 0.45], [2.375, 0.3]],
      bot: [[-2.375, 0.3], [-2.1, 0.2], [-1.6, 0.13], [1.7, 0.13], [2.1, 0.12], [2.375, 0.14]],
      plan: [[-2.375, 0.72], [-2.1, 0.88], [-1.38, 0.99], [-0.5, 0.9], [0.4, 0.87], [1.42, 0.985], [1.95, 0.9], [2.375, 0.7]],
      cab: cab({ k: 0.07, wBase: 0.04, wx0: 0.72, wy0: 0.64, wx1: 0.0, wy1: 0.98, rx1: -0.8, ry1: 0.97, rx0: -1.35, ry0: 0.86, by: 0.64, hwB: 0.64, hwR: 0.46, roof: 0.98, wrap: 0.3 }),
      fenders: [[1.4, 0.58, 0.74, 0.34, 0.3, 0.3], [-1.38, 0.58, 0.7, 0.35, 0.35, 0.33]],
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

  /* ---------- Das Formfeld ---------- */
  function feldBauen(P) {
    var hl = P.L / 2, hwM = P.W / 2, X0 = -hl - 0.5, X1 = hl + 0.5, cb = P.cab, i;
    var yTop = lut(P.top, X0, X1), yBot = lut(P.bot, X0, X1);
    var hwBase = lut(P.plan.map(function (q) { return [q[0], q[1] * hwM]; }), X0, X1);
    var wide = P.wide ? P.wideD : 0;
    function hwf(x) { if (!wide) return hwBase(x); var a = (x - P.xf) / 0.75, b = (x - P.xr) / 0.85; return hwBase(x) + wide * Math.max(Math.exp(-a * a), Math.exp(-b * b)); }
    var rTop = P.rTop, rBot = P.rBot, crown = P.crown, tumble = P.tumble, capR = P.capR, kArch = P.kArch, ridge = P.ridge || 0;
    var fen = P.fenders || [], nf = fen.length, ins = P.intakes || [], ni = ins.length;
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
      if (r > rm) r = rm; if (r > hwy * 0.6) r = hwy * 0.6;
      var qx = az - (hwy - r), qy = (yy > yc ? yy - yc : yc - yy) - (hh - r), ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, mq = qx > qy ? qx : qy;
      var d = sqrt(ox * ox + oy * oy) + (mq < 0 ? mq : 0) - r;
      d = smax(d, (x < 0 ? -x : x) - hl, capR);
      for (i = 0; i < nf; i++) { var F = fen[i], zc = hwf(F[0]) - F[5]; d = smin(d, ell(x - F[0], y - F[1], az - zc, F[2], F[3], F[4]), 0.17); }
      if (cb) {
        var dF = nFx * (x - cb.wx0) + nFy * (y - cb.wy0) + cb.wrap * az * az;
        var dR = nRx * (x - cb.rx0) + nRy * (y - cb.ry0) + cb.wrapR * az * az;
        var dRoof = y + cb.crown * az * az - cb.roof, dBase = (cb.by - 0.05) - y, dS = (az - (cb.hwB - sl * (y - cb.by))) * sn;
        var dc = smax(smax(smax(dF, dR, cb.k), smax(dRoof, dBase, cb.k), cb.k), dS, cb.k);
        d = smin(d, dc, P.kBlend);
      }
      for (i = 0; i < ni; i++) {
        var I = ins[i], c;
        if (I.t === "s") c = box3(x - I.cx - (I.sh || 0) * (y - I.cy), y - I.cy, az - hwf(I.cx), I.hx, I.hy, I.hz, I.r);
        else if (I.t === "t") { var cr = Math.cos(I.rot || 0), sr = Math.sin(I.rot || 0), tx = x - I.cx, tz = az - I.cz; c = box3(cr * tx + sr * tz, y - I.cy, -sr * tx + cr * tz, I.hx, I.hy, I.hz, I.r); }
        else if (I.t === "f") c = box3(x - hl, y - I.cy, az, I.hz, I.hy, I.hx, I.r);
        else c = box3(x + hl, y - I.cy, az, I.hz, I.hy, I.hx, I.r);
        d = smax(d, -c, 0.03);
      }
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
        var dRoof = y + cb.crown * az * az - cb.roof, dBase = (cb.by - 0.05) - y, dS = (az - (cb.hwB - sl * (y - cb.by))) * sn;
        // Fensterflächen: Seite, Frontscheibe, Heckscheibe. Jede ist nur nahe ihrer Ebene aktiv und hält Abstand zu den anderen (Säulen, Dach, Fensterlinie).
        var gS = min(0.045 + dS, min(min(-dF - cb.wA, -dR - cb.wC), min(-dRoof - cb.wRoof, -dBase - cb.wBase)));
        if (cb.bx !== undefined) gS = min(gS, abs(x - cb.bx) - cb.bw);
        var gF = min(0.045 + dF, min(min(-dS - cb.wA, -dRoof - cb.wRoof), -dBase - cb.wBase));
        var gR = min(0.045 + dR, min(min(-dS - cb.wA, -dRoof - cb.wRoof), -dBase - cb.wBase));
        g = max(gS, max(gF, gR));
      }
      for (j = 0; j < 2; j++) { var W = wheels[j], dx = x - W.x, dy = y - W.R, r = sqrt(dx * dx + dy * dy); dk = max(dk, min(0.014 - (r - W.Ra), az - (W.zin - 0.03))); }
      for (j = 0; j < ni; j++) {
        var I = ins[j];
        if (I.t === "s") dk = max(dk, min(rr(x - I.cx - (I.sh || 0) * (y - I.cy), y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), az - (hwf(I.cx) - 0.3)));
        else if (I.t === "t") { var cr2 = Math.cos(I.rot || 0), sr2 = Math.sin(I.rot || 0), tx2 = x - I.cx, tz2 = az - I.cz; dk = max(dk, min(rr(cr2 * tx2 + sr2 * tz2, -sr2 * tx2 + cr2 * tz2, I.hx + 0.004, I.hz + 0.004, I.r), y - (I.cy - 0.1))); }
        else if (I.t === "f") dk = max(dk, min(rr(az, y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), x - (hl - 0.7)));
        else dk = max(dk, min(rr(az, y - I.cy, I.hx + 0.01, I.hy + 0.01, I.r), -x - (hl - 0.7)));
      }
      if (gr) dk = max(dk, min(rr(az, y - gr.cy, gr.hx, gr.hy, 0.04), x - (hl - 0.7)));
      if (P.rearDark) dk = max(dk, min(P.rearDark - y, -x - (hl - 0.42)));
      if (P.frontDark) dk = max(dk, min(P.frontDark - y, x - (hl - 0.4)));
      if (P.scoop) { var Sc2 = P.scoop; dk = max(dk, min(rr(az, y - (Sc2.cy - Sc2.hy * 0.05), Sc2.hz * 0.74, Sc2.hy * 0.6, 0.02), x - (Sc2.cx + Sc2.hx - 0.09))); }
      var ds = door ? rr(x - (door.x0 + door.x1) / 2, y - (door.y0 + door.y1) / 2, (door.x1 - door.x0) / 2, (door.y1 - door.y0) / 2, door.r) : 1;
      var dh = hood ? rr(x - (hood.x0 + hood.x1) / 2, az, (hood.x1 - hood.x0) / 2, hood.hz, hood.r) : 1;
      var lens = -1, led = -1, lensR = -1;
      if (lf) { var c = Math.cos(lf.rot), s = Math.sin(lf.rot), px = az - lf.cz, py = y - lf.cy, qx = c * px + s * py, qy = -s * px + c * py; lens = min(rr(qx, qy, lf.hx, lf.hy, lf.r), x - (hl - 0.8)); led = min(rr(qx, qy + lf.hy * 0.2, lf.hx * 0.9, lf.hy * 0.3, lf.r * 0.5), x - (hl - 0.8)); }
      if (lr) { var c2 = Math.cos(lr.rot), s2 = Math.sin(lr.rot), px2 = az - lr.cz, py2 = y - lr.cy; lensR = min(rr(c2 * px2 + s2 * py2, -s2 * px2 + c2 * py2, lr.hx, lr.hy, lr.r), -x - (hl - 0.8)); }
      var ds2 = door2 ? rr(x - (door2.x0 + door2.x1) / 2, y - (door2.y0 + door2.y1) / 2, (door2.x1 - door2.x0) / 2, (door2.y1 - door2.y0) / 2, door2.r) : 1;
      o[0] = g; o[1] = dk; o[2] = ds; o[3] = dh; o[4] = lens; o[5] = lensR; o[6] = ds2; o[7] = led;
    }

    // Abfragen an der Oberfläche
    function surfY(x, z) { var y = P.H + 0.3, i2; for (; y > 0; y -= 0.02) if (f(x, y, z) < 0) break; if (y <= 0) return 0; var a = y, b = y + 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(x, m, z) < 0) a = m; else b = m; } return (a + b) / 2; }
    function wandZ(x, y) { var z = hwM + 0.3, i2; for (; z > 0; z -= 0.02) if (f(x, y, z) < 0) break; if (z <= 0) return 0; var a = z, b = z + 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(x, y, m) < 0) a = m; else b = m; } return (a + b) / 2; }
    function endX(y, z, dir) { var x = dir * (hl + 0.3), i2; for (; dir * x > -hl; x -= dir * 0.02) if (f(x, y, z) < 0) break; var a = x, b = x + dir * 0.02; for (i2 = 0; i2 < 22; i2++) { var m = (a + b) / 2; if (f(m, y, z) < 0) a = m; else b = m; } return (a + b) / 2; }
    return { f: f, masken: masken, surfY: surfY, wandZ: wandZ, endX: endX, hwf: hwf, yTop: yTop, yBot: yBot, wheels: wheels, hl: hl };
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
    var m = new T.MeshPhysicalMaterial(lackWerte(hex, finish)), E = opt.E, U = { uCH: { value: opt.carbonHaube ? 1 : 0 } };
    if (E) { // Lampen und Radkästen werden im Shader pixelgenau gezeichnet (Zahlen kommen aus dem Typ)
      var W = E.F.wheels, lf = E.P.lampF || { cz: 0, cy: 0, hx: 0, hy: 0, rot: 0, r: 0 }, lr = E.P.lampR || { cz: 0, cy: 0, hx: 0, hy: 0, rot: 0, r: 0 }, g8 = E.F.hl - 0.8;
      U.uW0 = { value: new T.Vector4(W[0].x, W[0].R, W[0].Ra, W[0].zin) }; U.uW1 = { value: new T.Vector4(W[1].x, W[1].R, W[1].Ra, W[1].zin) };
      U.uLF = { value: new T.Vector4(lf.cz, lf.cy, lf.hx, lf.hy) }; U.uLF2 = { value: new T.Vector4(lf.rot, lf.r, g8, lf.x ? 1 : 0) };
      U.uLR = { value: new T.Vector4(lr.cz, lr.cy, lr.hx, lr.hy) }; U.uLR2 = { value: new T.Vector4(lr.rot, lr.r, g8, 0) };
      var gq = E.P.grill, hsq = E.P.horse || (opt.horse ? { cy: 0.28, w: 0.15, h: 0.12 } : null); U.uGR = { value: gq && !E.P.nogrille ? new T.Vector4(gq.cy, gq.hx, gq.hy, 1) : new T.Vector4(0, 0, 0, 0) }; U.uHS = { value: hsq ? new T.Vector4(hsq.cy, hsq.w, hsq.h, 1) : new T.Vector4(0, 0, 0, 0) };
      var vt = E.P.vent; U.uV0 = { value: vt ? new T.Vector4(vt.cx, vt.cz, vt.hx, vt.hz) : new T.Vector4(0, 0, 0, 0) }; U.uV1 = { value: new T.Vector4(vt ? vt.rot : 0, vt ? vt.r : 0, vt ? 1 : 0, 0) };
    }
    m.onBeforeCompile = function (sh) {
      var k; for (k in U) sh.uniforms[k] = U[k];
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aM0; attribute vec4 aM1; varying vec4 vM0; varying vec4 vM1; varying vec3 vNl; varying vec3 vPl;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvM0 = aM0; vM1 = aM1; vNl = normal; vPl = position;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec4 vM0; varying vec4 vM1; varying vec3 vNl; varying vec3 vPl;\nuniform float uCH; uniform vec4 uW0; uniform vec4 uW1; uniform vec4 uLF; uniform vec4 uLF2; uniform vec4 uLR; uniform vec4 uLR2; uniform vec4 uV0; uniform vec4 uV1; uniform vec4 uGR; uniform vec4 uHS;\n" +
          "float aa(float v){ float w = max(fwidth(v), 1e-5); return clamp(v / w + 0.5, 0.0, 1.0); }\n" +
          "float rrG(vec2 p, vec2 h, float r){ vec2 q = abs(p) - (h - r); return -(length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r); }\n" +
          "float radD(vec4 w){ vec2 d = vec2(vPl.x - w.x, vPl.y - w.y); return min(0.014 - (length(d) - w.z), abs(vPl.z) - (w.w - 0.03)); }\n" +
          "vec2 lampQ(vec4 l, vec4 l2){ vec2 p = vec2(abs(vPl.z) - l.x, vPl.y - l.y); float c = cos(l2.x), s = sin(l2.x); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }")
        .replace("#include <color_fragment>", "#include <color_fragment>\n" +
          "float gGlas = aa(vM0.x); float gRand = aa(vM0.x + 0.014) - gGlas;\n" +
          "float gDunkel = max(aa(vM0.y), max(smoothstep(-0.03, 0.01, radD(uW0)), smoothstep(-0.03, 0.01, radD(uW1))));\n" +
          "float gTuer = clamp((1.0 - aa(abs(vM0.z) - 0.0022)) + (1.0 - aa(abs(vM1.z) - 0.0022)), 0.0, 1.0) * smoothstep(0.55, 0.8, abs(vNl.z));\n" +
          "float gHaubeN = smoothstep(0.6, 0.85, vNl.y);\n" +
          "float gHaube = (1.0 - aa(abs(vM0.w) - 0.0022)) * gHaubeN;\n" +
          "float gHFl = aa(vM0.w) * gHaubeN * uCH;\n" +
          "vec2 qF = lampQ(uLF, uLF2); vec2 qR = lampQ(uLR, uLR2);\n" +
          "float gLV = aa(min(rrG(qF, uLF.zw, uLF2.y), vPl.x - uLF2.z)) * smoothstep(0.1, 0.4, vNl.x);\n" +
          "float gLed = aa(min(rrG(vec2(qF.x, qF.y + uLF.w * 0.2), vec2(uLF.z * 0.9, uLF.w * 0.3), uLF2.y * 0.5), vPl.x - uLF2.z)) * smoothstep(0.1, 0.4, vNl.x);\n" +
          "float gLH = aa(min(rrG(qR, uLR.zw, uLR2.y), -vPl.x - uLR2.z)) * smoothstep(0.1, 0.4, -vNl.x);\n" +
          "if (uLF2.w > 0.5) { vec2 qX = lampQ(uLF, vec4(-uLF2.x, uLF2.y, uLF2.z, 0.0)); float gX = aa(min(rrG(qX, vec2(uLF.z * 0.7, uLF.w), uLF2.y), vPl.x - uLF2.z)) * smoothstep(0.1, 0.4, vNl.x); gLV = max(gLV, gX); gLed = max(gLed, gX); }\n" +
          "float xm = step(0.5, uLF2.w); gLed *= xm; float fr = smoothstep(0.1, 0.4, vNl.x);\n" +
          "float gDrl = (1.0 - xm) * aa(min(rrG(vec2(qF.x, qF.y - uLF.w * 0.6), vec2(uLF.z * 0.9, uLF.w * 0.14), uLF2.y * 0.3), vPl.x - uLF2.z)) * fr;\n" +
          "float lp = length(vec2(qF.x + uLF.z * 0.32, qF.y + uLF.w * 0.12)); float gPrj = (1.0 - xm) * aa(min(0.011 - abs(lp - uLF.w * 0.42), vPl.x - uLF2.z)) * fr; float gPrC = (1.0 - xm) * aa(min(uLF.w * 0.16 - lp, vPl.x - uLF2.z)) * fr;\n" +
          "float gRim = (1.0 - xm) * clamp(aa(min(rrG(qF, uLF.zw + 0.012, uLF2.y + 0.012), vPl.x - uLF2.z)) * fr - gLV, 0.0, 1.0);\n" +
          "float gGr = 0.0, gGrS = 0.0, gGrF = 0.0, gHsF = 0.0, gHsI = 0.0;\n" +
          "if (uGR.w > 0.5) { vec2 pg = vec2(abs(vPl.z), vPl.y - uGR.x); float fg = smoothstep(0.3, 0.6, vNl.x) * step(uLF2.z + 0.3, vPl.x); gGr = aa(rrG(pg, uGR.yz, 0.035)) * fg; gGrF = clamp(aa(rrG(pg, uGR.yz + 0.014, 0.045)) * fg - gGr, 0.0, 1.0); gGrS = smoothstep(0.28, 0.42, abs(fract(pg.y * 34.0) - 0.5)); }\n" +
          "if (uHS.w > 0.5) { vec2 ph = vec2(abs(vPl.z), vPl.y - uHS.x); float fh = smoothstep(0.3, 0.6, vNl.x) * step(uLF2.z + 0.3, vPl.x); float oh = rrG(ph, uHS.yz, min(uHS.y, uHS.z) * 0.95); gHsI = aa(oh) * fh; gHsF = aa(0.011 - abs(oh)) * step(-uHS.z * 0.45, ph.y) * fh; }\n" +
          "float gWeb = abs(mod(floor(vPl.x * 70.0) + floor(vPl.z * 70.0), 2.0) - 1.0) * 0.5 + 0.5;\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.019, 0.022) * gWeb, gHFl);\n" +
          "diffuseColor.rgb *= 1.0 - 0.8 * clamp(gTuer + gHaube, 0.0, 1.0);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.011, 0.018), gGlas);\n" +
          "float gVent = 0.0; float gSlat = 0.0; if (uV1.z > 0.5) { vec2 pv = vec2(vPl.x - uV0.x, abs(vPl.z) - uV0.y); float cv = cos(uV1.x), sv = sin(uV1.x); vec2 qv = vec2(cv * pv.x + sv * pv.y, -sv * pv.x + cv * pv.y); gVent = aa(rrG(qv, uV0.zw, uV1.y)) * smoothstep(0.55, 0.85, vNl.y); gSlat = smoothstep(0.25, 0.55, abs(fract(qv.x * 16.0) - 0.5)); }\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012) + vec3(0.03) * gSlat, gVent);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), max(gRand, gDunkel));\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01) + vec3(0.30) * gGrS, gGr);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.68), max(gGrF, max(gHsF, gRim)));\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), gHsI * (1.0 - gHsF));\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.03, 0.04), gLV);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.72, 0.76), gPrj);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.002, 0.004), gLH);")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.09, gGlas); roughnessFactor = mix(roughnessFactor, 0.6, max(gRand, gDunkel)); roughnessFactor = mix(roughnessFactor, 0.32, gHFl); roughnessFactor = mix(roughnessFactor, 0.16, max(gGrF, max(gHsF, gRim)));")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, gGlas); metalnessFactor = mix(metalnessFactor, 0.0, max(gRand, gDunkel)); metalnessFactor = mix(metalnessFactor, 0.3, gHFl); metalnessFactor = mix(metalnessFactor, 1.0, max(gGrF, max(gHsF, gRim))); metalnessFactor = mix(metalnessFactor, 0.85, gGr * gGrS);")
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - 0.92 * gGlas;\n#endif")
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 1.0 - 0.78 * gGlas;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.96, 0.9) * (gLed * 4.0 + gDrl * 3.2 + gPrC * 1.6) + vec3(0.7, 0.85, 1.0) * gLV * 0.25 + vec3(0.9, 0.006, 0.004) * gLH * 1.1;");
    };
    return m;
  }

  /* ---------- Zwischenspeicher: ein Körper pro Typ ---------- */
  var cache = {};
  function koerper(typKey, wide, qualitaet, fertig) {
    var key = typKey + (wide ? "+" : "") + "@" + qualitaet;
    if (cache[key] && cache[key].geo) { fertig(cache[key]); return; }
    if (cache[key] && cache[key].wartend) { cache[key].wartend.push(fertig); return; }
    var P0 = TYPEN[typKey] || TYPEN.super, P = {}, k; for (k in P0) P[k] = P0[k]; P.wide = !!wide;
    var F = feldBauen(P), entry = cache[key] = { wartend: [fertig], P: P, F: F, geo: null };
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
    var hl = F.hl, zs = n === 0 ? [0.4] : n === 1 ? [0.42] : n === 2 ? [-0.42, 0.42] : [-0.58, -0.28, 0.28, 0.58], r = n === 0 ? 0.032 : n === 3 ? 0.052 : 0.05, y = F.yBot(-hl + 0.1) + (n === 0 ? 0.05 : 0.09), hw = F.hwf(-hl + 0.3);
    var L = n === 0 ? 0.1 : 0.16, pro = n === 0 ? 0.015 : 0.04;
    zs.forEach(function (zf) {
      var z = zf * hw, xe = F.endX(y, z, -1), mat = n === 0 ? dunkel : n === 3 ? titan : chrom;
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
      var zw = F.wandZ(m.x, m.y - 0.09), gr = new T.Group();
      var h = new T.Mesh(new T.SphereGeometry(1, 18, 12), lack); h.scale.set(0.115, 0.068, 0.095); h.position.set(0, 0, 0.0); gr.add(h);
      var fl = new T.Mesh(new T.CircleGeometry(1, 20), dunkel); fl.scale.set(0.06, 0.036, 1); fl.position.set(-0.0, 0.0, 0.0); fl.rotation.y = PI + 0.12; fl.position.x = -0.074; fl.rotation.y = -PI / 2 + 0.1; gr.add(fl);
      var arm = new T.Mesh(new T.CylinderGeometry(0.012, 0.016, 0.13, 10), dunkel); arm.rotation.x = PI / 2 - 0.22; arm.position.set(0.02, -0.028, -0.075); gr.add(arm);
      gr.position.set(m.x - 0.03, m.y - 0.02, sg * (zw + 0.15)); gr.rotation.y = sg < 0 ? PI : 0; gr.rotation.y += sg * 0.0; g.add(gr);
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
    var d = tiefe(P, spec.fahrwerk);
    karo.position.y = -d;
    var lack = lackMaterial(spec.farbe, spec.lack, { carbonHaube: (spec.motor | 0) >= 5, E: E, horse: !!spec.horse }), lackE = lackEinfach(spec.farbe, spec.lack), carbon = carbonMat();
    var dunkel = new T.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.55, metalness: 0.4 });
    var chrom = new T.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 1, roughness: 0.08 });
    var titan = new T.MeshStandardMaterial({ color: 0x7a86a0, metalness: 1, roughness: 0.22, emissive: 0x16306a, emissiveIntensity: 0.55 });
    karo.add(new T.Mesh(E.geo, lack));
    spiegelBauen(karo, P, F, lackE, dunkel);
    griffe(karo, P, F, lackE, dunkel);
    spoilerBauen(karo, P, F, P.stockWing ? max(spec.spoiler | 0, 3) : max(spec.spoiler | 0, spec.wing0 | 0), lackE, carbon);
    bodykitBauen(karo, P, F, spec.bodykit | 0, carbon);
    auspuffBauen(karo, P, F, spec.auspuff | 0, chrom, titan, dunkel);
    haubeBauen(karo, P, F, spec.motor | 0, carbon, dunkel, lackE);
    var hl = F.hl, ty = F.yTop(-hl + 0.1), by = F.yBot(-hl + 0.1);
    if (arch !== "super" && arch !== "hyper" && arch !== "sport") plakette(karo, F, 1, F.yBot(hl - 0.2) + (arch === "suv" ? 0.3 : 0.26), plattenMat());
    plakette(karo, F, -1, by + (ty - by) * (arch === "sedan" || arch === "lux" ? 0.34 : 0.3) + 0.02, plattenMat());
    if (P.rails) reling(karo, P, F, dunkel);
    vis.add(karo);
    // Räder (vorne und hinten haben verschiedene Maße)
    var st = spec.felgen | 0, variant = spec.variant | 0, rv = radBauen(P, F.wheels[0], st, variant, arch), rh = radBauen(P, F.wheels[1], st, variant, arch), reifen = [];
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
    var arch = TYPEN[spec.arch] ? spec.arch : "sedan";
    var sp = {}, k; for (k in spec) sp[k] = spec[k]; sp.arch = arch;
    koerper(arch, (sp.bodykit | 0) >= 4, h || (window.AutoBau && window.AutoBau.qualitaet) || QUAL, function (E) {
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
    var L = [[20, 160, 62, 78, 5, [1, 1, 1]], [200, 330, 8, 22, 5, [1, 1, 1]], [30, 150, 5, 18, 4.5, [0.85, 0.93, 1]], [170, 200, 5, 40, 3.5, [0.2, 0.9, 1]], [330, 360, 5, 30, 3, [1, 0.3, 0.7]], [0, 40, 5, 30, 2.5, [0.2, 0.9, 1]]];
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
    var rim1 = new T.DirectionalLight(0x36e0ff, 1.2); rim1.position.set(-6, 3, -4); this.s.add(rim1);
    var rim2 = new T.DirectionalLight(0xff4fa3, 0.9); rim2.position.set(5, 2.5, -5); this.s.add(rim2);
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
    TYPEN: TYPEN, koerper: koerper, lackMaterial: lackMaterial, bauen: bauen, Buehne: Buehne, umgebung: umgebung, qualitaet: QUAL,
    freimachen: freiMachen, fuerThree: function () { return T; },
    _intern: { smin: smin, smax: smax, lut: lut, rr: rr, box3: box3, ell: ell, feldBauen: feldBauen, netz: netz }
  };
})();
