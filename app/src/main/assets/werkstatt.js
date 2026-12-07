/* THEBot Werkstatt: 3D-Garage im Stil von LS Customs.
   Wird von index.html nachgeladen, sobald man in der Garage ein Auto antippt.
   Das 3D-Modell wird mit Three.js aus Formen gebaut (kein Foto, kein fertiges Modell), je nach Klasse als Hypercar, Sportwagen, Limousine, SUV usw.
   Gekauft wird über den Bot: die App schickt "-werkstatt kaufen ..." und der Bot bucht nur vom Hauptkonto ab. */
(function () {
  "use strict";
  if (window.Werkstatt) return;
  var A = window.WerkstattApp; // Brücke zur App (daten, befehl, busy, meld, hinweis), setzt index.html
  if (!A) return;
  var SKRIPT = (document.currentScript && document.currentScript.src) || "";
  var BASIS = SKRIPT.replace(/[^\/]*$/, "");

  /* ---------- Karosserie-Typen: Maße in Metern, x = Länge (vorne +x), y = Höhe, z = Breite ---------- */
  var ARCH = {
    hyper: { L: 4.6, W: 2.02, wb: 2.68, wr: 0.37, gc: 0.1, nose: 0.4, hood: 0.62, hoodX: 1.05, belt: 0.8, roof: 1.13, cabF: 0.6, roofF: 0.1, roofR: -0.62, cabR: -1.12, deckX: -1.75, deck: 0.92, tail: 0.76, lights: "slit", cab: 0.78 },
    super: { L: 4.55, W: 1.98, wb: 2.66, wr: 0.36, gc: 0.1, nose: 0.42, hood: 0.66, hoodX: 1.05, belt: 0.82, roof: 1.17, cabF: 0.58, roofF: 0.05, roofR: -0.68, cabR: -1.15, deckX: -1.75, deck: 0.92, tail: 0.78, lights: "slit", cab: 0.8 },
    sport: { L: 4.5, W: 1.9, wb: 2.65, wr: 0.35, gc: 0.11, nose: 0.5, hood: 0.74, hoodX: 0.95, belt: 0.88, roof: 1.28, cabF: 0.55, roofF: 0.05, roofR: -0.8, cabR: -1.15, deckX: -1.75, deck: 0.97, tail: 0.88, lights: "angry", cab: 0.82 },
    kompakt: { L: 4.0, W: 1.78, wb: 2.55, wr: 0.31, gc: 0.13, nose: 0.58, hood: 0.84, hoodX: 0.95, belt: 0.95, roof: 1.48, cabF: 0.62, roofF: 0.2, roofR: -0.95, cabR: -1.4, deckX: -1.65, deck: 1.0, tail: 0.82, lights: "round", cab: 0.84 },
    klein: { L: 3.65, W: 1.7, wb: 2.38, wr: 0.29, gc: 0.14, nose: 0.6, hood: 0.84, hoodX: 0.9, belt: 0.95, roof: 1.5, cabF: 0.55, roofF: 0.2, roofR: -0.85, cabR: -1.28, deckX: -1.5, deck: 1.0, tail: 0.84, lights: "round", cab: 0.84 },
    sedan: { L: 4.85, W: 1.87, wb: 2.85, wr: 0.33, gc: 0.13, nose: 0.58, hood: 0.86, hoodX: 1.25, belt: 0.96, roof: 1.46, cabF: 0.78, roofF: 0.3, roofR: -0.78, cabR: -1.1, deckX: -1.95, deck: 0.98, tail: 0.9, lights: "angry", cab: 0.84 },
    lux: { L: 5.2, W: 1.95, wb: 3.12, wr: 0.35, gc: 0.14, nose: 0.62, hood: 0.92, hoodX: 1.4, belt: 1.0, roof: 1.5, cabF: 0.9, roofF: 0.32, roofR: -0.85, cabR: -1.2, deckX: -2.1, deck: 1.02, tail: 0.94, lights: "angry", cab: 0.84 },
    suv: { L: 4.85, W: 1.97, wb: 2.9, wr: 0.42, gc: 0.22, nose: 0.8, hood: 1.12, hoodX: 1.25, belt: 1.2, roof: 1.8, cabF: 0.88, roofF: 0.58, roofR: -1.25, cabR: -1.58, deckX: -2.08, deck: 1.32, tail: 1.1, lights: "angry", cab: 0.86 }
  };
  var KLASSEN = { "Kleinwagen": "klein", "Kompaktklasse": "kompakt", "Mittelklasse": "sedan", "Obere Mittelklasse": "sedan", "Oberklasse": "lux", "Luxusklasse": "lux", "SUV": "suv", "Sportwagen": "sport", "Supersportwagen": "super", "Hypercar": "hyper", "Sonderfahrzeug": "sport" };
  function archVon(car) {
    var n = String(car.name || "").toLowerCase();
    if (/lebkuchen|k[aä]fero/.test(n)) return "klein";
    if (/pullmann/.test(n)) return "suv";
    if (/rentier/.test(n)) return "sport";
    if (/schlitten/.test(n)) return "hyper";
    if (/pokal/.test(n)) return "super";
    return KLASSEN[car.klasse] || "sedan";
  }
  var TEIL_REIHE = ["motor", "farbe", "felgen", "spoiler", "bodykit", "auspuff", "fahrwerk", "neon"];
  var FINISH = ["Serie", "Metallic", "Matt", "Chrom"];

  var T = null; // THREE, wird erst beim Öffnen geladen
  function laden(fertig, fehler) {
    if (window.THREE) { T = window.THREE; fertig(); return; }
    var s = document.createElement("script");
    s.src = BASIS + "three.min.js";
    s.onload = function () { T = window.THREE; T ? fertig() : fehler(); };
    s.onerror = fehler;
    document.head.appendChild(s);
  }

  /* ---------- Hilfen für Geometrie ---------- */
  // Weiche Normalen: zusammenfallende Punkte teilen sich eine gemittelte Normale (sieht rund statt kantig aus)
  function glaetten(geo) {
    var p = geo.attributes.position, n = new Float32Array(p.count * 3), akk = {}, i, k;
    var a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), f = new T.Vector3();
    var key = function (v) { return Math.round(v.x * 200) + "_" + Math.round(v.y * 200) + "_" + Math.round(v.z * 200); };
    var idx = geo.index ? geo.index.array : null, cnt = idx ? idx.length : p.count;
    for (i = 0; i < cnt; i += 3) {
      var i0 = idx ? idx[i] : i, i1 = idx ? idx[i + 1] : i + 1, i2 = idx ? idx[i + 2] : i + 2;
      a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
      f.subVectors(c, b).cross(new T.Vector3().subVectors(a, b));
      [[i0, a], [i1, b], [i2, c]].forEach(function (e) {
        k = key(e[1]); var s = akk[k] || (akk[k] = new T.Vector3()); s.add(f);
      });
    }
    for (i = 0; i < p.count; i++) {
      a.fromBufferAttribute(p, i); var s2 = akk[key(a)]; if (s2) { f.copy(s2).normalize(); n[i * 3] = f.x; n[i * 3 + 1] = f.y; n[i * 3 + 2] = f.z; }
    }
    geo.setAttribute("normal", new T.BufferAttribute(n, 3));
    return geo;
  }
  function extrudiere(shape, breite, bev, formen) {
    var g = new T.ExtrudeGeometry(shape, { depth: Math.max(0.05, breite - 2 * bev), bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelOffset: 0, bevelSegments: 4, curveSegments: 1 });
    g.translate(0, 0, -(breite - 2 * bev) / 2);
    if (formen) { var p = g.attributes.position; for (var i = 0; i < p.count; i++) { var z = p.getZ(i); p.setZ(i, z * formen(p.getX(i), p.getY(i))); } }
    g.computeVertexNormals();
    return glaetten(g);
  }
  function box(w, h, d, mat, x, y, z) { var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x || 0, y || 0, z || 0); return m; }
  function zyl(rt, rb, h, seg, mat, x, y, z, rx, ry, rz) { var m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 20), mat); m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0); return m; }

  function kennzeichen() {
    var c = document.createElement("canvas"); c.width = 256; c.height = 64; var x = c.getContext("2d");
    x.fillStyle = "#f4f4ef"; x.fillRect(0, 0, 256, 64); x.fillStyle = "#1a3d9c"; x.fillRect(0, 0, 26, 64);
    x.fillStyle = "#111"; x.font = "bold 40px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("TH·BOT 1", 142, 34);
    x.strokeStyle = "#222"; x.lineWidth = 3; x.strokeRect(2, 2, 252, 60);
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }
  function glow(rgb) {
    var c = document.createElement("canvas"); c.width = c.height = 128; var x = c.getContext("2d");
    var g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.5, "rgba(255,255,255,.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c);
  }
  function umgebung() { // Spiegelungen: dunkler Hallenhimmel mit hellen Lichtboxen
    var c = document.createElement("canvas"); c.width = 1024; c.height = 512; var x = c.getContext("2d");
    var g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, "#5f86c8"); g.addColorStop(0.45, "#2c4a80"); g.addColorStop(0.55, "#1a2b4d"); g.addColorStop(1, "#0a111f"); x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
    x.fillStyle = "rgba(255,255,255,.95)"; [[80, 60, 220, 50], [420, 40, 260, 40], [760, 70, 200, 55], [250, 160, 120, 30], [620, 150, 160, 24]].forEach(function (r) { x.fillRect(r[0], r[1], r[2], r[3]); });
    x.fillStyle = "rgba(54,224,255,.45)"; x.fillRect(0, 250, 1024, 10); x.fillStyle = "rgba(255,79,163,.4)"; x.fillRect(0, 280, 1024, 6);
    var t = new T.CanvasTexture(c); t.mapping = T.EquirectangularReflectionMapping; t.colorSpace = T.SRGBColorSpace; return t;
  }
  function podest() {
    var c = document.createElement("canvas"); c.width = c.height = 512; var x = c.getContext("2d");
    var g = x.createRadialGradient(256, 256, 20, 256, 256, 256); g.addColorStop(0, "#1b2a44"); g.addColorStop(0.7, "#0e1626"); g.addColorStop(1, "#070b14"); x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = "rgba(54,224,255,.55)"; x.lineWidth = 3; [200, 232, 250].forEach(function (r, i) { x.globalAlpha = i === 0 ? 0.8 : 0.35; x.beginPath(); x.arc(256, 256, r, 0, 7); x.stroke(); });
    x.globalAlpha = 0.14; x.lineWidth = 1; for (var i = -256; i <= 256; i += 32) { x.beginPath(); x.moveTo(256 + i, 0); x.lineTo(256 + i, 512); x.moveTo(0, 256 + i); x.lineTo(512, 256 + i); x.stroke(); }
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  /* ---------- Das Auto ---------- */
  function lackMaterial(hex, finish) {
    var o = { color: new T.Color(hex), metalness: 0.35, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.15 };
    if (finish === 1) { o.metalness = 0.85; o.roughness = 0.24; o.clearcoat = 1; o.clearcoatRoughness = 0.05; }
    else if (finish === 2) { o.metalness = 0.15; o.roughness = 0.82; o.clearcoat = 0; }
    else if (finish === 3) { o.metalness = 1; o.roughness = 0.1; o.clearcoat = 0.4; o.envMapIntensity = 2.4; }
    return new T.MeshPhysicalMaterial(o);
  }
  function felgenBauen(S, wr, breite) { // Rad: Reifen, Felge nach Stil, Bremsscheibe
    var g = new T.Group();
    var reifen = new T.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.9, metalness: 0 });
    var tire = zyl(wr, wr, breite, 36, reifen, 0, 0, 0, Math.PI / 2, 0, 0); g.add(tire);
    var wulst = new T.Mesh(new T.TorusGeometry(wr * 0.9, breite * 0.12, 8, 36), reifen); wulst.position.z = breite / 2 - 0.02; g.add(wulst);
    var w2 = wulst.clone(); w2.position.z = -breite / 2 + 0.02; g.add(w2);
    var st = S.felgen, dunkel = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.6 });
    var def = [
      { n: 5, w: 0.075, c: 0x9aa0a8, m: 0.8, r: 0.35 },
      { n: 5, w: 0.115, c: 0xdde2e8, m: 0.9, r: 0.2 },
      { n: 10, w: 0.04, c: 0x16181b, m: 0.6, r: 0.4 },
      { n: 6, w: 0.1, c: 0xf2f4f8, m: 1, r: 0.04 },
      { n: 7, w: 0.09, c: 0xd4a72c, m: 1, r: 0.18 }
    ][st];
    var fm = new T.MeshStandardMaterial({ color: def.c, metalness: def.m, roughness: def.r });
    var rr = wr * 0.74, front = breite / 2 - 0.01;
    g.add(zyl(rr, rr, breite * 0.96, 36, st === 4 ? dunkel : fm, 0, 0, 0, Math.PI / 2, 0, 0)); // Felgenbett
    g.add(zyl(rr * 0.86, rr * 0.86, 0.02, 36, dunkel, 0, 0, front, Math.PI / 2, 0, 0)); // dunkle Schüssel
    for (var i = 0; i < def.n; i++) {
      var a = (i / def.n) * Math.PI * 2, L = rr * 0.86;
      var sp = box(L, def.w, 0.035, fm, Math.cos(a) * L / 2, Math.sin(a) * L / 2, front + 0.012); sp.rotation.z = a; g.add(sp);
    }
    var ring = new T.Mesh(new T.TorusGeometry(rr * 0.98, 0.018, 8, 40), fm); ring.position.z = front; g.add(ring);
    g.add(zyl(rr * 0.17, rr * 0.17, 0.05, 16, fm, 0, 0, front + 0.02, Math.PI / 2, 0, 0)); // Nabe
    var bremse = new T.MeshStandardMaterial({ color: 0x59606a, metalness: 0.8, roughness: 0.4 });
    g.add(zyl(rr * 0.78, rr * 0.78, 0.03, 28, bremse, 0, 0, front - 0.1, Math.PI / 2, 0, 0));
    var sattel = box(0.16, rr * 0.5, 0.07, new T.MeshStandardMaterial({ color: st > 1 ? 0xe0a00a : 0xc4161c, roughness: 0.4 }), 0, rr * 0.42, front - 0.1); g.add(sattel);
    return g;
  }
  function spoilerBauen(S, P, lack, carbon, topY) {
    var g = new T.Group(), n = S.spoiler;
    if (!n) return g;
    var sx = -P.L / 2 + 0.34, sy = topY(sx), W = P.W;
    var dunkel = carbon;
    if (n === 1) { var l = box(0.34, 0.035, W * 0.78, lack, sx, sy + 0.05, 0); l.rotation.z = 0.16; g.add(l); }
    if (n === 2) {
      var f = box(0.36, 0.04, W * 0.9, lack, sx - 0.02, sy + 0.3, 0); f.rotation.z = 0.08; g.add(f);
      [-1, 1].forEach(function (s) { g.add(box(0.05, 0.3, 0.05, dunkel, sx, sy + 0.14, s * W * 0.28)); });
    }
    if (n === 3) {
      var f3 = box(0.42, 0.04, W * 0.98, dunkel, sx - 0.04, sy + 0.36, 0); f3.rotation.z = 0.1; g.add(f3);
      [-1, 1].forEach(function (s) { g.add(box(0.06, 0.36, 0.05, dunkel, sx, sy + 0.16, s * W * 0.27)); g.add(box(0.4, 0.14, 0.02, lack, sx - 0.04, sy + 0.38, s * W * 0.49)); });
    }
    if (n === 4) {
      var f4 = box(0.46, 0.04, W * 1.0, dunkel, sx - 0.06, sy + 0.46, 0); f4.rotation.z = 0.12; g.add(f4);
      var f5 = box(0.3, 0.035, W * 0.98, dunkel, sx - 0.2, sy + 0.62, 0); f5.rotation.z = 0.32; g.add(f5);
      [-1, 1].forEach(function (s) { g.add(box(0.06, 0.5, 0.05, dunkel, sx, sy + 0.2, s * W * 0.26)); g.add(box(0.5, 0.2, 0.02, lack, sx - 0.1, sy + 0.52, s * W * 0.5)); });
    }
    return g;
  }

  /* Karosserie als "Loft": viele Querschnitte entlang der Länge, jeder ein abgerundetes Rechteck (Superellipse).
     So entsteht eine glatte, runde Form statt einer kantigen Strangpresse. */
  function sstep(a, b, x) { var t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function spow(v, e) { return (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), e); }
  function loft(st, M, ringFn, mat) {
    var pos = [], idx = [], n = st.length, i, j, cx = 0, cy = 0;
    st.forEach(function (s) { for (j = 0; j < M; j++) { var q = ringFn(s, j / M); pos.push(s.x, q[0], q[1]); cy += q[0]; } cx += s.x; });
    for (i = 0; i < n - 1; i++) for (j = 0; j < M; j++) { var a = i * M + j, b = i * M + (j + 1) % M, c = (i + 1) * M + j, d = (i + 1) * M + (j + 1) % M; idx.push(a, b, c, b, d, c); }
    [[0, 1], [n - 1, -1]].forEach(function (e) { // Endkappen als Fächer zur Mitte
      var s = st[e[0]], k = pos.length / 3, my = 0; for (j = 0; j < M; j++) my += pos[(e[0] * M + j) * 3 + 1]; pos.push(s.x, my / M, 0);
      for (j = 0; j < M; j++) { var r0 = e[0] * M + j, r1 = e[0] * M + (j + 1) % M; idx.push(k, r0, r1); }
    });
    var g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    // jedes Dreieck nach außen drehen (Mittelpunkt der Form als Bezug)
    var mid = new T.Vector3(cx / n, cy / (n * M), 0), A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), nn = new T.Vector3(), ct = new T.Vector3(), pp = g.attributes.position;
    for (i = 0; i < idx.length; i += 3) {
      A.fromBufferAttribute(pp, idx[i]); B.fromBufferAttribute(pp, idx[i + 1]); C.fromBufferAttribute(pp, idx[i + 2]);
      nn.subVectors(B, A).cross(ct.subVectors(C, A)); ct.copy(A).add(B).add(C).multiplyScalar(1 / 3).sub(mid);
      if (nn.dot(ct) < 0) { var t0 = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t0; }
    }
    g.setIndex(idx); g.computeVertexNormals();
    return new T.Mesh(g, mat);
  }
  function stab(p1, p2, dick, mat) { // dünner Balken zwischen zwei Punkten (Dachsäulen)
    var d = new T.Vector3().subVectors(p2, p1), m = new T.Mesh(new T.BoxGeometry(d.length(), dick, dick), mat);
    m.position.copy(p1).add(p2).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), d.normalize()); return m;
  }

  function autoBauen(spec) {
    var P = ARCH[spec.arch] || ARCH.sedan, W = P.W, half = P.L / 2;
    var root = new T.Group(), body = new T.Group();
    var lack = lackMaterial(spec.farbe, spec.lack);
    var carbon = new T.MeshStandardMaterial({ color: 0x101214, roughness: 0.4, metalness: 0.6 });
    var schwarz = new T.MeshStandardMaterial({ color: 0x07080a, roughness: 0.6, metalness: 0.3 });
    var glas = new T.MeshPhysicalMaterial({ color: 0x1a2a3c, metalness: 0.9, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });

    // Seitenansicht: Oberkante der Karosserie als glatte Kurve
    var ctrl = [[-half, P.tail], [-half + 0.22, P.tail + 0.07], [P.deckX, P.deck], [P.cabR, P.belt], [P.cabF, P.belt], [P.hoodX, P.hood], [half - 0.3, P.nose + 0.08], [half, P.nose]];
    var kurve = new T.CatmullRomCurve3(ctrl.map(function (c) { return new T.Vector3(c[0], c[1], 0); }), false, "centripetal");
    var top = kurve.getPoints(160);
    var topY = function (x) { var b = top[0], d = 9; for (var i = 0; i < top.length; i++) { var e = Math.abs(top[i].x - x); if (e < d) { d = e; b = top[i]; } } return b.y; };
    var botY = function (x) { var e = (x + half) / P.L; return P.gc + 0.13 * sstep(0.9, 1, e) + 0.16 * sstep(0.1, 0, e); };
    var halbW = function (x) { var e = (x + half) / P.L; return W / 2 * (1 - 0.3 * Math.pow(sstep(0.8, 1, e), 1.3) - 0.2 * Math.pow(sstep(0.14, 0, e), 1.3)); };
    var NX = 3.1, NYO = 4.4, NYU = 2.4; // Rundung der Seiten, der Oberseite und der Unterseite
    var wandZ = function (x, y) { var t = topY(x), b = botY(x), yc = (t + b) / 2, hh = Math.max(0.02, (t - b) / 2), r = Math.min(0.999, Math.abs(y - yc) / hh); return halbW(x) * Math.pow(1 - Math.pow(r, y > yc ? NYO : NYU), 1 / NX); };
    var oberY = function (x, z) { var t = topY(x), b = botY(x), yc = (t + b) / 2, hh = (t - b) / 2, r = Math.min(0.999, Math.abs(z) / halbW(x)); return yc + hh * Math.pow(1 - Math.pow(r, NX), 1 / NYO); };

    var st = [], NS = 100; for (var i = 0; i <= NS; i++) st.push({ x: -half + P.L * (0.5 - 0.5 * Math.cos(Math.PI * i / NS)) });
    body.add(loft(st, 40, function (s, t) {
      var tt = topY(s.x), bb = botY(s.x), yc = (tt + bb) / 2, hh = Math.max(0.02, (tt - bb) / 2), a = t * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      return [yc + hh * spow(sn, 2 / (sn > 0 ? NYO : NYU)), halbW(s.x) * spow(c, 2 / NX)];
    }, lack));

    // Kabine (Scheiben) als Loft darüber
    var hz = [[P.cabR, P.belt - 0.03], [P.cabR + (P.roofR - P.cabR) * 0.55, P.belt + (P.roof - P.belt) * 0.5], [P.roofR - 0.02, P.roof - 0.05], [P.roofR + 0.18, P.roof], [P.roofF - 0.18, P.roof], [P.roofF + 0.02, P.roof - 0.05], [P.roofF + (P.cabF - P.roofF) * 0.45, P.belt + (P.roof - P.belt) * 0.5], [P.cabF, P.belt - 0.03]];
    var dk = new T.CatmullRomCurve3(hz.map(function (c) { return new T.Vector3(c[0], c[1], 0); }), false, "centripetal").getPoints(60);
    var cabY = function (x) { var b = dk[0], d = 9; for (var i = 0; i < dk.length; i++) { var e = Math.abs(dk[i].x - x); if (e < d) { d = e; b = dk[i]; } } return b.y; };
    var cabHW = function (x) { var h = Math.max(0, Math.min(1, (cabY(x) - P.belt) / (P.roof - P.belt))); return W / 2 * ((0.9 - (0.9 - P.cab * 0.78) * h)); };
    var cs = [], NC = 44; for (i = 0; i <= NC; i++) cs.push({ x: P.cabR + (P.cabF - P.cabR) * (0.5 - 0.5 * Math.cos(Math.PI * i / NC)) });
    body.add(loft(cs, 28, function (s, t) {
      var tt = cabY(s.x), bb = P.belt - 0.05, yc = (tt + bb) / 2, hh = Math.max(0.012, (tt - bb) / 2), a = t * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      return [yc + hh * spow(sn, 2 / (sn > 0 ? 3.2 : 2)), cabHW(s.x) * spow(c, 2 / 3.2)];
    }, glas));
    // Dach, Säulen und Fensterrahmen in Wagenfarbe
    var cabZ = function (x, y) { var tt = cabY(x), bb = P.belt - 0.05, yc = (tt + bb) / 2, hh = Math.max(0.012, (tt - bb) / 2), r = Math.min(0.999, Math.abs(y - yc) / hh); return cabHW(x) * Math.pow(1 - Math.pow(r, y > yc ? 3.2 : 2), 1 / 3.2); };
    var rW = cabHW((P.roofF + P.roofR) / 2) * 0.6;
    body.add(box(P.roofF - P.roofR - 0.34, 0.03, rW * 2, lack, (P.roofF + P.roofR) / 2, P.roof - 0.005, 0));
    [-1, 1].forEach(function (sz) {
      var P3 = function (x, y) { return new T.Vector3(x, y, sz * cabZ(x, y)); };
      var vF = P3(P.cabF - 0.04, P.belt - 0.01), oF = P3(P.roofF + 0.03, cabY(P.roofF + 0.03) - 0.04), oR = P3(P.roofR - 0.03, cabY(P.roofR - 0.03) - 0.04), vR = P3(P.cabR + 0.05, P.belt - 0.01);
      body.add(stab(vF, oF, 0.055, lack)); body.add(stab(oR, vR, spec.arch === "suv" ? 0.12 : 0.1, lack)); body.add(stab(oF, oR, 0.04, lack));
      var bx = (P.roofF + P.roofR) / 2 - 0.1; body.add(stab(P3(bx, P.belt - 0.01), P3(bx - 0.03, cabY(bx) - 0.04), 0.05, lack));
      body.add(stab(new T.Vector3(P.cabR + 0.1, P.belt + 0.01, sz * cabHW(P.cabR + 0.12)), new T.Vector3(P.cabF - 0.1, P.belt + 0.01, sz * cabHW(P.cabF - 0.12)), 0.035, carbon)); // Fensterlinie
    });

    // Details an der Karosserie
    var hlM = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfefff, emissiveIntensity: 1.7, roughness: 0.2 });
    var rot = new T.MeshStandardMaterial({ color: 0xff1a1a, emissive: 0xff0d0d, emissiveIntensity: 1.5, roughness: 0.3 });
    [-1, 1].forEach(function (sz) {
      var fx = half - 0.02, fz = sz * halbW(half - 0.06) * 0.6, fy = (topY(half - 0.08) + botY(half)) / 2 + 0.035;
      var lt = P.lights === "slit" ? [0.05, 0.05, 0.4] : P.lights === "round" ? [0.05, 0.14, 0.17] : [0.05, 0.085, 0.32];
      body.add(box(lt[0], lt[1], lt[2], hlM, fx, fy, fz));
      body.add(box(0.05, 0.03, 0.34, carbon, fx - 0.005, fy + lt[1] / 2 + 0.02, fz)); // Lidstrich
      var tx = -half - 0.004, tz = sz * halbW(-half + 0.06) * 0.62;
      body.add(box(0.07, 0.07, 0.3, rot, tx, (topY(tx + 0.1) + botY(tx)) / 2 + 0.02, tz));
      body.add(box(0.15, 0.1, 0.17, lack, P.cabF + 0.05, P.belt + 0.07, sz * (cabHW(P.cabF) + 0.1))); // Spiegel
      body.add(box(0.012, P.belt - P.gc - 0.28, 0.012, schwarz, P.cabF - 0.3, (P.belt + P.gc + 0.12) / 2, sz * wandZ(P.cabF - 0.3, (P.belt + P.gc) / 2)));
      body.add(box(0.012, P.belt - P.gc - 0.28, 0.012, schwarz, P.cabR + 0.28, (P.belt + P.gc + 0.12) / 2, sz * wandZ(P.cabR + 0.28, (P.belt + P.gc) / 2)));
      body.add(box(0.15, 0.028, 0.02, carbon, P.cabF - 0.55, P.belt - 0.12, sz * wandZ(P.cabF - 0.55, P.belt - 0.12))); // Türgriff
    });
    if (P.lights === "slit" || spec.arch === "sport") body.add(box(0.05, 0.04, W * 0.55, rot, -half - 0.004, (topY(-half + 0.1) + botY(-half)) / 2 + 0.01, 0));
    body.add(box(0.06, P.nose - P.gc - 0.2 > 0.1 ? Math.min(0.2, P.nose - P.gc - 0.2) : 0.1, halbW(half) * 1.05, schwarz, half - 0.01, (P.gc + 0.13 + P.nose) / 2 - 0.04, 0)); // Grill / Lufteinlass
    if (spec.arch === "hyper" || spec.arch === "super" || spec.arch === "sport") [-1, 1].forEach(function (sz) { body.add(box(0.55, 0.15, 0.03, schwarz, -0.55, P.belt - 0.2, sz * wandZ(-0.55, P.belt - 0.2))); }); // Seiteneinlässe
    var kz = kennzeichen(), pm = new T.MeshStandardMaterial({ map: kz, roughness: 0.5 });
    var kzv = new T.Mesh(new T.PlaneGeometry(0.46, 0.115), pm); kzv.position.set(half + 0.012, P.gc + 0.19, 0); kzv.rotation.y = Math.PI / 2; body.add(kzv);
    var kzh = new T.Mesh(new T.PlaneGeometry(0.46, 0.115), pm); kzh.position.set(-half - 0.012, (topY(-half + 0.1) + botY(-half)) / 2 - 0.1, 0); kzh.rotation.y = -Math.PI / 2; body.add(kzh);
    body.add(box(P.L - 0.4, 0.04, W * 0.8, schwarz, 0, P.gc + 0.04, 0));

    // Tuning: Motor (sichtbare Teile auf der Haube)
    var mx = (P.hoodX + P.cabF) / 2 + 0.05;
    if (spec.motor >= 2) for (var v = 0; v < 4; v++) body.add(box(0.03, 0.02, 0.3, carbon, mx - 0.1 + v * 0.065, oberY(mx - 0.1 + v * 0.065, 0) + 0.008, 0));
    if (spec.motor >= 3) { var sc = box(0.26, 0.075, 0.3, carbon, mx + 0.3, oberY(mx + 0.3, 0) + 0.035, 0); sc.rotation.z = -0.15; body.add(sc); }
    if (spec.motor >= 4) [-1, 1].forEach(function (sz) { body.add(box(0.2, 0.06, 0.1, carbon, mx - 0.28, oberY(mx - 0.28, sz * 0.3) + 0.025, sz * 0.3)); });
    if (spec.motor >= 5) { var xs = top.filter(function (q) { return q.x > P.cabF + 0.04 && q.x < half - 0.3; }); if (xs.length > 2) { var band = new T.Shape(); band.moveTo(xs[0].x, xs[0].y + 0.014); xs.forEach(function (q) { band.lineTo(q.x, q.y + 0.014); }); for (var jj = xs.length - 1; jj >= 0; jj--) band.lineTo(xs[jj].x, xs[jj].y - 0.01); var bm = new T.Mesh(new T.ExtrudeGeometry(band, { depth: 0.32, bevelEnabled: false }), carbon); bm.position.z = -0.16; body.add(bm); } }
    // Bodykit
    var br = spec.bodykit >= 4 ? 1.07 : 1;
    if (spec.bodykit >= 1) body.add(box(0.32, 0.035, halbW(half) * 1.9, carbon, half - 0.1, P.gc + 0.02, 0));
    if (spec.bodykit >= 2) [-1, 1].forEach(function (sz) { body.add(box(P.wb - 0.55, 0.09, 0.06, carbon, 0, P.gc + 0.06, sz * wandZ(0, P.gc + 0.08) * 0.97)); });
    if (spec.bodykit >= 3) { body.add(box(0.38, 0.035, halbW(-half) * 1.8, carbon, -half - 0.08, P.gc + 0.04, 0)); for (var f = -3; f <= 3; f++) body.add(box(0.32, 0.13, 0.018, carbon, -half - 0.08, P.gc + 0.11, f * W * 0.1)); }
    // Auspuff
    var chrom = new T.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 1, roughness: 0.08 });
    var titan = new T.MeshStandardMaterial({ color: 0x6a7a96, metalness: 1, roughness: 0.25, emissive: 0x1a3a7a, emissiveIntensity: 0.4 });
    var rohre = spec.auspuff === 0 ? [[0.0, 0.3, 0.035, schwarz]] : spec.auspuff === 1 ? [[0.0, 0.5, 0.055, chrom]] : spec.auspuff === 2 ? [[-0.5, 0.52, 0.06, chrom], [0.5, 0.52, 0.06, chrom]] : [[-0.62, 0.55, 0.065, titan], [-0.34, 0.55, 0.065, titan], [0.34, 0.55, 0.065, titan], [0.62, 0.55, 0.065, titan]];
    rohre.forEach(function (r) { body.add(zyl(r[2], r[2], 0.2, 18, r[3], -half - 0.02, botY(-half) + 0.06, r[0] * W * 0.5 * 0.8, 0, 0, Math.PI / 2)); });
    body.add(spoilerBauen(spec, P, lack, carbon, topY));

    // Räder, Radkästen
    var fahrwerkTiefer = [0, 0.02, 0.04, 0.075][spec.fahrwerk | 0], lift = 0.05 - fahrwerkTiefer, rb = 0.3, wheels = [];
    body.position.y = lift;
    [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
      var x = sx * P.wb / 2, wz = wandZ(x, P.wr); // wz: Wand im Körper-Maßstab; Räder liegen außerhalb der Körper-Gruppe, daher dort mal br
      var rad = felgenBauen(spec, P.wr, rb); rad.position.set(x, P.wr, sz * (wz * br - 0.12)); if (sz < 0) rad.rotation.y = Math.PI; root.add(rad); wheels.push(rad);
      var bogen = new T.Mesh(new T.CircleGeometry(P.wr * 1.13, 30), new T.MeshBasicMaterial({ color: 0x030304 }));
      bogen.position.set(x, P.wr - lift, sz * (wz + 0.006)); if (sz < 0) bogen.rotation.y = Math.PI; body.add(bogen);
      var lip = new T.Mesh(new T.TorusGeometry(P.wr * 1.14, br > 1 ? 0.055 : 0.022, 8, 30, Math.PI * 1.02), lack); lip.position.set(x, P.wr - lift, sz * (wz + 0.012)); lip.rotation.z = -0.01; body.add(lip);
    }); });
    if (br > 1) body.scale.z = br;
    root.add(body);

    if (spec.neon) {
      var nc = new T.Color(spec.neon);
      var gl = new T.Mesh(new T.PlaneGeometry(P.L + 2.4, W + 2), new T.MeshBasicMaterial({ map: glow(), color: nc, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false }));
      gl.rotation.x = -Math.PI / 2; gl.position.y = 0.025; root.add(gl);
      var nm = new T.MeshBasicMaterial({ color: nc });
      [-1, 1].forEach(function (sz) { root.add(box(P.L - 0.9, 0.025, 0.025, nm, 0, P.gc + lift - 0.03, sz * (W / 2 - 0.12))); });
      root.add(box(0.025, 0.025, W - 0.5, nm, half - 0.5, P.gc + lift - 0.03, 0)); root.add(box(0.025, 0.025, W - 0.5, nm, -half + 0.5, P.gc + lift - 0.03, 0));
      var nl = new T.PointLight(nc, 2.4, 5, 1.6); nl.position.set(0, 0.2, 0); root.add(nl);
    }
    root.userData = { P: P, wheels: wheels };
    return root;
  }

  /* ---------- Die Bühne (Szene, Kamera, Steuerung) ---------- */
  function Buehne(canvas) {
    var self = this;
    this.r = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.r.outputColorSpace = T.SRGBColorSpace; this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    this.s = new T.Scene(); this.s.environment = umgebung();
    this.k = new T.PerspectiveCamera(36, 1, 0.1, 80);
    this.s.add(new T.HemisphereLight(0x9bbcff, 0x0a0d14, 0.8));
    var key = new T.DirectionalLight(0xffffff, 2.9); key.position.set(4, 7, 5); this.s.add(key);
    var rim1 = new T.DirectionalLight(0x36e0ff, 1.6); rim1.position.set(-6, 3, -4); this.s.add(rim1);
    var rim2 = new T.DirectionalLight(0xff4fa3, 1.1); rim2.position.set(5, 2.5, -5); this.s.add(rim2);
    var bod = new T.Mesh(new T.CircleGeometry(5.2, 64), new T.MeshStandardMaterial({ map: podest(), roughness: 0.55, metalness: 0.45, envMapIntensity: 0.6 }));
    bod.rotation.x = -Math.PI / 2; this.s.add(bod); this.boden = bod;
    var schatten = new T.Mesh(new T.PlaneGeometry(7.2, 4), new T.MeshBasicMaterial({ map: glow(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false }));
    schatten.rotation.x = -Math.PI / 2; schatten.position.y = 0.01; this.s.add(schatten); this.schatten = schatten;
    this.auto = null;
    this.ziel = new T.Vector3(0, 0.55, 0); this.zielW = this.ziel.clone();
    this.yaw = 0.7; this.pitch = 0.2; this.dist = 7.2; this.yawW = 0.7; this.pitchW = 0.2; this.distW = 7.2;
    this.still = 0; this.laeuft = false; this.aktiv = new Map(); this.pinch = 0;
    canvas.addEventListener("pointerdown", function (e) { canvas.setPointerCapture(e.pointerId); self.aktiv.set(e.pointerId, [e.clientX, e.clientY]); self.still = 0; self.pinch = 0; });
    canvas.addEventListener("pointermove", function (e) {
      var p = self.aktiv.get(e.pointerId); if (!p) return;
      var dx = e.clientX - p[0], dy = e.clientY - p[1]; self.aktiv.set(e.pointerId, [e.clientX, e.clientY]); self.still = 0;
      if (self.aktiv.size === 2) {
        var pts = Array.from(self.aktiv.values()), d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        if (self.pinch) self.distW = Math.max(3.2, Math.min(12, self.distW * (self.pinch / d))); self.pinch = d; return;
      }
      self.yawW -= dx * 0.008; self.yaw = self.yawW; self.pitchW = Math.max(0.04, Math.min(0.9, self.pitchW + dy * 0.004));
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
    var tf = Math.tan(this.k.fov * Math.PI / 360), asp = Math.max(0.5, this.k.aspect);
    var breit = (P.L * 0.84 + P.W * 0.55) / 2, hoch = (P.roof + 0.9) / 2; // halbe Breite im 3/4-Blick, halbe Höhe samt Boden
    this.grundDist = Math.max(4.6, Math.max(breit / (tf * Math.min(asp, 2.4) * 0.86), hoch / (tf * 0.9)));
    if (!this.distGesetzt) { this.distW = this.dist = this.grundDist; this.distGesetzt = true; }
  };
  Buehne.prototype.freigeben = function () {
    if (!this.auto) return;
    this.s.remove(this.auto);
    this.auto.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) { var m = o.material; (Array.isArray(m) ? m : [m]).forEach(function (x) { if (x.map && x.map.dispose) x.map.dispose(); x.dispose(); }); } });
    this.auto = null;
  };
  Buehne.prototype.setAuto = function (neu) {
    this.freigeben(); this.auto = neu; this.s.add(neu); this.kameraPassen();
    this.schatten.scale.set(neu.userData.P.L / 4.6, neu.userData.P.W / 2, 1);
  };
  Buehne.prototype.kamera = function (art) {
    var P = this.auto.userData.P, g = this.grundDist || 7;
    if (art === "front") { this.yawW = Math.PI / 2; this.pitchW = 0.12; this.distW = g * 0.9; this.zielW.set(0, 0.55, 0); }
    else if (art === "seite") { this.yawW = 0; this.pitchW = 0.06; this.distW = g * 1.1; this.zielW.set(0, 0.55, 0); }
    else if (art === "heck") { this.yawW = -Math.PI / 2; this.pitchW = 0.12; this.distW = g * 0.9; this.zielW.set(0, 0.55, 0); }
    else if (art === "rad") { this.yawW = 0.15; this.pitchW = 0.1; this.distW = Math.max(3.4, g * 0.42); this.zielW.set(P.wb / 2, P.wr, 0); }
    else { this.yawW = 0.7; this.pitchW = 0.2; this.distW = g; this.zielW.set(0, 0.55, 0); }
    this.still = -120; // kurz nicht weiterdrehen
  };
  Buehne.prototype.start = function () {
    if (this.laeuft) return; this.laeuft = true; var self = this;
    (function ticke() {
      if (!self.laeuft) return; requestAnimationFrame(ticke);
      if (document.hidden) return;
      self.groesse();
      var a = 0.12;
      if (self.aktiv.size === 0 && ++self.still > 150) self.yawW += 0.004;
      self.yaw += (self.yawW - self.yaw) * a; self.pitch += (self.pitchW - self.pitch) * a; self.dist += (self.distW - self.dist) * a; self.ziel.lerp(self.zielW, a);
      var cp = Math.cos(self.pitch), x = Math.sin(self.yaw) * cp * self.dist, y = Math.sin(self.pitch) * self.dist + 0.2, z = Math.cos(self.yaw) * cp * self.dist;
      self.k.position.set(self.ziel.x + x, Math.max(0.15, self.ziel.y + y), self.ziel.z + z); self.k.lookAt(self.ziel);
      self.r.render(self.s, self.k);
    })();
  };
  Buehne.prototype.stop = function () { this.laeuft = false; };
  Buehne.prototype.weg = function () { this.stop(); try { this.freigeben(); this.r.dispose(); if (this.r.forceContextLoss) this.r.forceContextLoss(); } catch (e) {} };

  /* ---------- Oberfläche ---------- */
  var CSS = ".wk{position:fixed;inset:0;z-index:72;display:flex;flex-direction:column;background:radial-gradient(900px 500px at 50% 0%,#14264a 0%,#070b14 62%);color:var(--fg,#e4efff);font-family:var(--body,system-ui,sans-serif);padding-top:env(safe-area-inset-top,0px)}" +
    ".wk-top{display:flex;align-items:center;gap:8px;padding:8px 12px}.wk-top button{border:1px solid var(--line,#1b2b45);background:rgba(11,18,32,.7);color:inherit;border-radius:12px;min-width:42px;height:42px;font-size:20px;line-height:1}" +
    ".wk-t{flex:1;min-width:0}.wk-t b{display:block;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wk-t small{color:var(--muted,#8aa0bf)}" +
    ".wk-bank{text-align:right;font-size:12px;color:var(--muted,#8aa0bf);line-height:1.25}.wk-bank b{display:block;color:var(--gold,#ffcf66);font-size:15px}" +
    ".wk-stage{position:relative;flex:0 0 auto;height:min(46vh,420px);min-height:230px}.wk-stage canvas{width:100%;height:100%;display:block}" +
    ".wk-bonus{position:absolute;left:12px;top:6px;padding:6px 11px;border-radius:999px;background:rgba(5,8,15,.7);border:1px solid var(--accent,#36e0ff);font-size:13px;font-weight:700}.wk-bonus i{font-style:normal;color:var(--ok,#4ade80)}" +
    ".wk-cam{position:absolute;right:10px;top:6px;display:flex;flex-direction:column;gap:6px}.wk-cam button{width:44px;height:34px;border-radius:10px;border:1px solid var(--line,#1b2b45);background:rgba(5,8,15,.7);color:inherit;font-size:11px}" +
    ".wk-swap{position:absolute;left:0;right:0;bottom:4px;display:flex;justify-content:space-between;padding:0 10px;pointer-events:none}.wk-swap button{pointer-events:auto;border:1px solid var(--line,#1b2b45);background:rgba(5,8,15,.7);color:inherit;border-radius:10px;padding:6px 12px;font-size:13px}" +
    ".wk-msg{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);max-width:92%;padding:8px 14px;border-radius:12px;background:rgba(5,8,15,.92);border:1px solid var(--line,#1b2b45);font-size:13px;text-align:center}.wk-msg.bad{border-color:var(--bad,#ff6b6b)}.wk-msg.ok{border-color:var(--ok,#4ade80)}" +
    ".wk-tabs{display:flex;gap:6px;overflow-x:auto;padding:6px 12px;scrollbar-width:none;flex:0 0 auto}.wk-tabs::-webkit-scrollbar{display:none}" +
    ".wk-tabs button{flex:0 0 auto;border:1px solid var(--line,#1b2b45);background:rgba(11,18,32,.7);color:inherit;border-radius:999px;padding:7px 13px;font-size:13px;white-space:nowrap}.wk-tabs button.an{border-color:var(--accent,#36e0ff);background:rgba(54,224,255,.14);font-weight:700}.wk-tabs small{opacity:.7;margin-left:3px}" +
    ".wk-list{flex:1;min-height:0;overflow-y:auto;padding:4px 12px 10px;-webkit-overflow-scrolling:touch}" +
    ".wk-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--line,#1b2b45);background:rgba(11,18,32,.6);color:inherit;border-radius:14px;padding:10px 12px;margin-bottom:8px;font:inherit}.wk-row.sel{border-color:var(--accent,#36e0ff);box-shadow:0 0 0 1px var(--accent,#36e0ff) inset}" +
    ".wk-row .wk-i{font-size:22px;flex:0 0 auto}.wk-row .wk-n{flex:1;min-width:0}.wk-row .wk-n b{display:block;font-size:14px}.wk-row .wk-n small{color:var(--muted,#8aa0bf)}.wk-row .wk-p{flex:0 0 auto;text-align:right;font-size:13px}" +
    ".wk-ok{color:var(--ok,#4ade80)}.wk-gold{color:var(--gold,#ffcf66)}.wk-lock{opacity:.55}" +
    ".wk-sw{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}.wk-sw button{width:36px;height:36px;border-radius:50%;border:2px solid var(--line,#1b2b45);padding:0}.wk-sw button.sel{border-color:#fff;box-shadow:0 0 0 2px var(--accent,#36e0ff)}.wk-sw button.zu{opacity:.45}" +
    ".wk-h{margin:8px 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#8aa0bf)}" +
    ".wk-foot{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line,#1b2b45);background:rgba(5,8,15,.92)}.wk-foot .wk-fi{flex:1;min-width:0;font-size:13px}.wk-foot .wk-fi b{display:block;font-size:15px}.wk-foot .wk-fi small{color:var(--muted,#8aa0bf)}" +
    ".wk-btn{border:0;border-radius:12px;padding:12px 18px;font:inherit;font-weight:800;background:linear-gradient(135deg,var(--accent,#36e0ff),var(--accent2,#7a5cff));color:var(--on,#04101a);white-space:nowrap}.wk-btn[disabled]{opacity:.45}.wk-btn.zweit{background:rgba(11,18,32,.8);color:inherit;border:1px solid var(--line,#1b2b45);font-weight:600}" +
    ".wk-lade{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted,#8aa0bf);font-size:14px;text-align:center;padding:20px}";

  var S = null; // Zustand der offenen Werkstatt
  var offen = false, buehne = null, root = null, baut = 0;

  function el(t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; }
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); };
  var zahl = function (n) { return Number(n || 0).toLocaleString("de-DE"); };
  var kurz = function (n) { n = Number(n || 0); var a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(2).replace(".", ",") + " Mrd" : a >= 1e6 ? (n / 1e6).toFixed(2).replace(".", ",") + " Mio" : a >= 1e4 ? Math.round(n / 1e3) + " Tsd" : zahl(Math.round(n)); };

  function daten() { var d = A.daten(); return d || null; }
  function autos() { var d = daten(); return (d && d.inventar && d.inventar.autos) || []; }
  function auto() { var l = autos(); for (var i = 0; i < l.length; i++) if (l[i].nr === S.nr) return l[i]; return null; }
  function wk() { var d = daten(); return d && ((d.inventar && d.inventar.werkstatt) || d.werkstatt) || null; } // der Bot legt es im Inventar ab
  function katalog() { var w = wk(); return w && w.katalog; }
  function bank() { var w = wk(); return (w && w.hauptkonto) || 0; }
  function preisVon(car, kat, teil, stufe) { if (stufe === (car.teile[teil] || 0) && car.kosten && car.kosten[teil] > 0) return car.kosten[teil]; var b = kat.teile[teil].stufen[stufe].b; return Math.max(1, Math.round(car.preis * b * kat.faktor)); }

  // Optik, die gerade gezeigt wird: Spielstand, darüber lokale Änderungen (bis der Bot sie bestätigt) und darüber die Vorschau
  function spec() {
    var car = auto(), kat = katalog(); if (!car || !kat) return null;
    var t = car.teile, l = car.look || {}, o = S.lokal[car.nr] || {}, v = S.vor || {};
    var pv = function (teil) { return v.teil === teil && v.stufe ? Math.max(v.stufe, t[teil] || 0) : null; }; // Vorschau einer noch nicht gekauften Stufe
    var wahl = function (k) { return o[k] != null ? o[k] : l[k]; };
    var farbeId = v.farbe || wahl("farbe") || car.std;
    var finish = v.lack != null ? v.lack : (pv("farbe") != null ? pv("farbe") : wahl("lack"));
    var s = {
      arch: archVon(car), farbe: (kat.farben[farbeId] || kat.farben[car.std] || { h: "#888888" }).h, lack: Math.max(0, finish | 0),
      felgen: pv("felgen") != null ? pv("felgen") : wahl("felgen") | 0, spoiler: pv("spoiler") != null ? pv("spoiler") : wahl("spoiler") | 0,
      bodykit: pv("bodykit") != null ? pv("bodykit") : t.bodykit | 0, auspuff: pv("auspuff") != null ? pv("auspuff") : t.auspuff | 0,
      fahrwerk: pv("fahrwerk") != null ? pv("fahrwerk") : t.fahrwerk | 0, motor: pv("motor") != null ? pv("motor") : t.motor | 0, neon: ""
    };
    var nId = v.neon || wahl("neon") || "blau";
    if (t.neon > 0 || v.neon || v.teil === "neon") s.neon = (kat.farben[nId] || kat.farben.blau).h;
    return s;
  }
  function zeichne() {
    var sp = spec(); if (!sp || !buehne) return;
    var key = JSON.stringify(sp) + "|" + S.nr; if (key === S.zuletzt) return; S.zuletzt = key;
    try { buehne.setAuto(autoBauen(sp)); } catch (e) { if (window.console) console.error("Werkstatt 3D", e); }
  }
  function melde(t, art) {
    if (!root) return; var m = root.querySelector(".wk-msg"); if (!m) return;
    m.className = "wk-msg" + (art ? " " + art : ""); m.textContent = t; m.style.display = t ? "" : "none";
    clearTimeout(S.mt); if (t) S.mt = setTimeout(function () { var x = root && root.querySelector(".wk-msg"); if (x) x.style.display = "none"; }, art === "bad" ? 7000 : 3500);
  }

  var TAB_INFO = { motor: "Mehr Leistung und mehr Gewinn bei jeder Fahrt", farbe: "Farbe und Finish: Metallic, Matt oder Chrom", felgen: "Neue Felgen für jede Klasse", spoiler: "Heckflügel von klein bis Rennflügel", bodykit: "Frontlippe, Schweller, Diffusor, Widebody", auspuff: "Sound und Optik hinten", fahrwerk: "Tiefer liegen, besser aussehen", neon: "Unterbodenbeleuchtung in deiner Farbe" };

  function kopf() {
    var car = auto(); if (!car || !root) return;
    var h = root.querySelector(".wk-t"); h.innerHTML = "<b>" + esc(car.name) + "</b><small>" + esc(car.klasse) + " · 🔧 " + (car.zustand == null ? 100 : car.zustand) + " %</small>";
    root.querySelector(".wk-bank").innerHTML = "🏛️ Hauptkonto<b>" + kurz(bank()) + " ₵</b>";
    root.querySelector(".wk-bonus").innerHTML = "💰 <i>+" + Math.round((car.bonus || 0) * 100) + " %</i> pro Fahrt";
    var l = autos(), i = l.findIndex(function (a) { return a.nr === S.nr; });
    root.querySelector(".wk-prev").style.visibility = l.length > 1 ? "" : "hidden"; root.querySelector(".wk-next").style.visibility = l.length > 1 ? "" : "hidden";
    root.querySelector(".wk-prev").textContent = "‹ " + (l[(i + l.length - 1) % l.length] || {}).e; root.querySelector(".wk-next").textContent = ((l[(i + 1) % l.length] || {}).e) + " ›";
  }
  function tabs() {
    var kat = katalog(), car = auto(); if (!kat || !car) return;
    root.querySelector(".wk-tabs").innerHTML = TEIL_REIHE.map(function (t) {
      var T0 = kat.teile[t]; return '<button type="button" data-tab="' + t + '" class="' + (S.tab === t ? "an" : "") + '">' + T0.emoji + " " + T0.name + "<small>" + (car.teile[t] || 0) + "/" + T0.stufen.length + "</small></button>";
    }).join("");
  }
  function farbenHtml(kat, wahl, gesperrt, art) {
    return '<div class="wk-sw">' + Object.keys(kat.farben).map(function (id) {
      return '<button type="button" data-farbe="' + art + ":" + id + '" class="' + (wahl === id ? "sel" : "") + (gesperrt ? " zu" : "") + '" style="background:' + kat.farben[id].h + '" aria-label="' + esc(kat.farben[id].n) + '"></button>';
    }).join("") + "</div>";
  }
  function liste() {
    var car = auto(), kat = katalog(); if (!car || !kat) return;
    var t = S.tab, T0 = kat.teile[t], st = car.teile[t] || 0, l = car.look || {}, o = S.lokal[car.nr] || {}, v = S.vor || {}, h = "";
    h += '<div class="wk-h">' + esc(TAB_INFO[t] || "") + "</div>";
    if (t === "farbe") {
      var farbeId = v.farbe || o.farbe || l.farbe || car.std;
      h += '<div class="wk-h">Farbe' + (st ? "" : " (erst Metallic-Lack kaufen)") + "</div>" + farbenHtml(kat, farbeId, !st, "lack");
      h += '<div class="wk-h">Finish</div><div class="wk-sw" style="gap:6px">' + FINISH.map(function (n, i) {
        var frei = i <= st, an = (v.lack != null ? v.lack : (o.lack != null ? o.lack : l.lack)) === i;
        return '<button type="button" data-finish="' + i + '" class="wk-btn zweit" style="padding:8px 12px;border-radius:10px;width:auto;height:auto' + (an ? ";border-color:var(--accent,#36e0ff)" : "") + (frei ? "" : ";opacity:.45") + '">' + n + (frei ? "" : " 🔒") + "</button>";
      }).join("") + "</div>";
    }
    if (t === "neon") {
      var nId = v.neon || o.neon || l.neon || "blau";
      h += '<div class="wk-h">Neon-Farbe' + (st ? "" : " (erst Neon kaufen)") + "</div>" + farbenHtml(kat, nId, !st, "neon");
    }
    if (t === "spoiler" || t === "felgen") {
      var cur = v[t] != null ? v[t] : (o[t] != null ? o[t] : l[t]);
      h += '<div class="wk-h">Eingebaut wählen</div><div class="wk-sw" style="gap:6px">' + ['<button type="button" data-stil="0" class="wk-btn zweit" style="padding:8px 12px;border-radius:10px;width:auto;height:auto' + (cur === 0 ? ";border-color:var(--accent,#36e0ff)" : "") + '">Serie</button>'].concat(T0.stufen.slice(0, st).map(function (s2, i) {
        return '<button type="button" data-stil="' + (i + 1) + '" class="wk-btn zweit" style="padding:8px 12px;border-radius:10px;width:auto;height:auto' + (cur === i + 1 ? ";border-color:var(--accent,#36e0ff)" : "") + '">' + esc(s2.n) + "</button>";
      })).join("") + "</div>";
    }
    h += '<div class="wk-h">Stufen</div>';
    T0.stufen.forEach(function (s2, i) {
      var preis = preisVon(car, kat, t, i), geh = i < st, naechste = i === st, vor = S.vor && S.vor.teil === t && S.vor.stufe === i + 1;
      h += '<button type="button" class="wk-row' + (vor ? " sel" : "") + (i > st ? " wk-lock" : "") + '" data-stufe="' + (i + 1) + '"><span class="wk-i">' + (geh ? "✅" : naechste ? T0.emoji : "🔒") + '</span><span class="wk-n"><b>' + esc(s2.n) + "</b><small>+" + Math.round(s2.b * 100) + " % Gewinn pro Fahrt</small></span>" +
        '<span class="wk-p ' + (geh ? "wk-ok" : "wk-gold") + '">' + (geh ? "Eingebaut" : zahl(preis) + " ₵") + "</span></button>";
    });
    root.querySelector(".wk-list").innerHTML = h;
  }
  function fuss() {
    var car = auto(), kat = katalog(); if (!car || !kat || !root) return;
    var f = root.querySelector(".wk-foot"), v = S.vor, h;
    if (S.warte) { f.innerHTML = '<div class="wk-fi"><b>Wird gebucht …</b><small>' + (S.warte.rep ? 'Der Bot repariert (Bargeld). Das dauert ein paar Sekunden.' : 'Der Bot bucht vom Hauptkonto ab. Das dauert ein paar Sekunden.') + '</small></div>'; return; }
    if (v && v.teil && v.stufe) {
      var T0 = kat.teile[v.teil], s2 = T0.stufen[v.stufe - 1], st = car.teile[v.teil] || 0, preis = preisVon(car, kat, v.teil, v.stufe - 1);
      var geh = v.stufe <= st, vorher = v.stufe > st + 1;
      h = '<div class="wk-fi"><b>' + T0.emoji + " " + esc(s2.n) + '</b><small>' + (geh ? "Schon eingebaut" : vorher ? "Erst die Stufen davor kaufen" : "+" + Math.round(s2.b * 100) + " % pro Fahrt · " + zahl(preis) + " ₵") + "</small></div>" +
        '<button type="button" class="wk-btn zweit" data-act="zurueck">Zurück</button>' + (geh || vorher ? "" : '<button type="button" class="wk-btn" data-act="kaufen">Kaufen</button>');
    } else if (v && (v.farbe || v.lack != null || v.neon)) {
      h = '<div class="wk-fi"><b>Vorschau</b><small>' + (car.teile.farbe || v.neon ? "Gefällt es dir? Dann übernehmen." : "Dafür brauchst du erst den Metallic-Lack (Lack).") + '</small></div><button type="button" class="wk-btn zweit" data-act="zurueck">Zurück</button>';
    } else {
      var rep = (car.zustand != null && car.zustand < 100);
      h = '<div class="wk-fi"><b>Tippe eine Stufe</b><small>Mit Vorschau am Auto. Bezahlt wird nur vom Hauptkonto.</small></div>' + (rep ? '<button type="button" class="wk-btn zweit" data-act="reparieren">🔧 Reparieren (Bargeld)</button>' : "");
    }
    f.innerHTML = h;
  }
  function alles() { kopf(); tabs(); liste(); fuss(); }

  /* ---------- Befehle an den Bot ---------- */
  function senden(c, nachher) {
    var versuche = 0;
    (function los() {
      if (!offen) return;
      if (A.busy() && versuche++ < 80) { setTimeout(los, 600); return; }
      A.befehl(c); if (nachher) nachher();
    })();
  }
  function wirdAktuell() { // vom App-Code aufgerufen, wenn neue Profildaten da sind
    if (!offen || !S) return;
    var car = auto(); if (!car) { schliessen(false); return; }
    var w = S.warte;
    if (w && w.gesendet) { // die Antwort auf unseren Kauf ist da
      S.warte = null;
      if (w.rep) melde(A.meld() || "Repariert.", /nicht|zu wenig|fehlt|leisten/i.test(A.meld() || "") ? "bad" : "ok");
      else if ((car.teile[w.teil] || 0) > w.vor) { S.vor = null; melde("✅ Eingebaut: " + katalog().teile[w.teil].stufen[(car.teile[w.teil] || 1) - 1].n, "ok"); }
      else melde(A.meld() || "Das hat nicht geklappt.", "bad");
    }
    // lokale Optik-Änderungen verfallen, sobald der Bot sie bestätigt hat (oder nach 25 s)
    var o = S.lokal[car.nr], l = car.look || {};
    if (o) Object.keys(o).forEach(function (k) { if (l[k] === o[k] || (Date.now() - (S.lokalT[car.nr + k] || 0) > 25000 && !S.queue.length)) delete o[k]; });
    alles(); zeichne();
  }
  function lokalSetzen(teil, wert, extra) {
    var car = auto(), o = S.lokal[car.nr] || (S.lokal[car.nr] = {});
    o[teil] = wert; S.lokalT[car.nr + teil] = Date.now();
    var cmd = "-werkstatt setzen " + car.nr + " " + (extra.cmd || "");
    S.queue = S.queue.filter(function (q) { return q.k !== extra.k; }); S.queue.push({ k: extra.k, cmd: cmd });
    clearTimeout(S.qt); S.qt = setTimeout(abarbeiten, 700);
  }
  function abarbeiten() {
    if (!offen || !S || !S.queue || !S.queue.length) return;
    var q = S.queue.shift();
    senden(q.cmd, function () { if (S.queue && S.queue.length) S.qt = setTimeout(abarbeiten, 1500); });
  }
  function klick(e) {
    var b = e.target.closest("button"); if (!b || !root.contains(b)) return;
    var car = auto(), kat = katalog(); if (!car || !kat) return;
    if (b.dataset.tab) { S.tab = b.dataset.tab; S.vor = null; tabs(); liste(); fuss(); zeichne(); var an = root.querySelector(".wk-tabs .an"); if (an && an.scrollIntoView) an.scrollIntoView({ inline: "center", block: "nearest" }); return; }
    if (b.id === "wkZu") { schliessen(true); return; }
    if (b.classList.contains("wk-prev") || b.classList.contains("wk-next")) {
      var l = autos(), i = l.findIndex(function (a) { return a.nr === S.nr; }), n = (i + (b.classList.contains("wk-next") ? 1 : l.length - 1)) % l.length;
      S.nr = l[n].nr; S.vor = null; S.warte = null; alles(); zeichne(); buehne.kamera("dreiviertel"); return;
    }
    if (b.dataset.cam) { buehne.kamera(b.dataset.cam); return; }
    if (b.dataset.stufe) { S.vor = { teil: S.tab, stufe: Number(b.dataset.stufe) }; liste(); fuss(); zeichne(); return; }
    if (b.dataset.stil != null) { var s = Number(b.dataset.stil); S.vor = null; lokalSetzen(S.tab, s, { k: S.tab, cmd: S.tab + " " + s }); alles(); zeichne(); return; }
    if (b.dataset.finish != null) {
      var fn = Number(b.dataset.finish), st = car.teile.farbe || 0;
      if (fn > st) { S.vor = { teil: "farbe", stufe: fn }; liste(); fuss(); zeichne(); return; }
      S.vor = null; lokalSetzen("lack", fn, { k: "farbe-stufe", cmd: "farbe " + fn }); alles(); zeichne(); return;
    }
    if (b.dataset.farbe) {
      var pr = b.dataset.farbe.split(":"), art = pr[0], id = pr[1];
      if (art === "lack") { var hat = (car.teile.farbe || 0) > 0; if (!hat) { S.vor = { farbe: id, lack: 1 }; liste(); fuss(); zeichne(); return; } S.vor = null; lokalSetzen("farbe", id, { k: "farbe", cmd: "farbe " + id }); }
      else { var hat2 = (car.teile.neon || 0) > 0; if (!hat2) { S.vor = { neon: id }; liste(); fuss(); zeichne(); return; } S.vor = null; lokalSetzen("neon", id, { k: "neon", cmd: "neon " + id }); }
      alles(); zeichne(); return;
    }
    if (b.dataset.act === "zurueck") { S.vor = null; alles(); zeichne(); return; }
    if (b.dataset.act === "reparieren") { S.warte = { rep: true, gesendet: false }; melde("Reparatur wird gebucht …"); fuss(); senden("-werkstatt reparieren " + car.nr, function () { if (S.warte) S.warte.gesendet = true; }); return; }
    if (b.dataset.act === "kaufen") {
      var v = S.vor, preis = preisVon(car, kat, v.teil, v.stufe - 1);
      if (v.stufe !== (car.teile[v.teil] || 0) + 1) return;
      if (bank() < preis) { melde("💸 Du kannst dir dies nicht leisten. Dir fehlen " + zahl(preis - bank()) + " ₵ auf dem Hauptkonto.", "bad"); return; }
      S.warte = { teil: v.teil, vor: car.teile[v.teil] || 0, gesendet: false }; fuss();
      senden("-werkstatt kaufen " + car.nr + " " + v.teil, function () { if (S.warte) S.warte.gesendet = true; });
    }
  }

  function oeffnen(nr) {
    if (offen) return;
    if (!wk()) { A.hinweis && A.hinweis("Die Werkstatt braucht den neuesten Bot-Stand (Owner: -update). Danach in der App aktualisieren."); return; }
    if (!document.getElementById("wkCss")) { var st = el("style"); st.id = "wkCss"; st.textContent = CSS; document.head.appendChild(st); }
    S = { nr: nr, tab: "motor", vor: null, lokal: {}, lokalT: {}, queue: [], warte: null, zuletzt: "" };
    root = el("div", "wk");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Werkstatt");
    root.innerHTML = '<div class="wk-top"><button type="button" id="wkZu" aria-label="Zurück">‹</button><div class="wk-t"></div><div class="wk-bank"></div></div>' +
      '<div class="wk-stage"><canvas></canvas><div class="wk-bonus"></div><div class="wk-cam"><button type="button" data-cam="dreiviertel">3/4</button><button type="button" data-cam="front">Front</button><button type="button" data-cam="seite">Seite</button><button type="button" data-cam="heck">Heck</button><button type="button" data-cam="rad">Rad</button></div>' +
      '<div class="wk-swap"><button type="button" class="wk-prev">‹</button><button type="button" class="wk-next">›</button></div><div class="wk-msg" style="display:none"></div><div class="wk-lade">3D wird geladen …</div></div>' +
      '<div class="wk-tabs"></div><div class="wk-list"></div><div class="wk-foot"></div>';
    document.body.appendChild(root); offen = true;
    root.addEventListener("click", klick);
    alles();
    try { history.pushState({ wk: 1 }, "", location.href); } catch (e) {}
    laden(function () {
      if (!offen) return;
      try {
        buehne = new Buehne(root.querySelector("canvas")); zeichne(); buehne.kamera("dreiviertel"); buehne.start();
        var l = root.querySelector(".wk-lade"); if (l) l.remove();
      } catch (e) { var l2 = root.querySelector(".wk-lade"); if (l2) l2.textContent = "3D wird auf diesem Gerät nicht unterstützt. Das Tuning unten funktioniert trotzdem."; if (window.console) console.error(e); }
    }, function () { var l = root && root.querySelector(".wk-lade"); if (l) l.textContent = "3D konnte nicht geladen werden. Das Tuning unten funktioniert trotzdem."; });
  }
  function schliessen(vonKnopf) {
    if (!offen) return; offen = false;
    clearTimeout(S.qt); if (S.queue && S.queue.length) { var rest = S.queue.slice(); S.queue = []; rest.forEach(function (q, i) { setTimeout(function () { A.busy() ? 0 : A.befehl(q.cmd); }, i * 1600); }); }
    try { if (buehne) buehne.weg(); } catch (e) {} buehne = null;
    if (root) { root.remove(); root = null; }
    if (vonKnopf) { try { if (history.state && history.state.wk) history.back(); } catch (e) {} }
    A.zu && A.zu();
  }
  window.addEventListener("popstate", function () { if (offen) schliessen(false); });

  window.Werkstatt = { oeffnen: oeffnen, schliessen: function () { schliessen(true); }, istOffen: function () { return offen; }, aktualisiere: wirdAktuell, _bauen: function (T0, sp) { T = T0; return autoBauen(sp); }, _archVon: archVon };
})();
