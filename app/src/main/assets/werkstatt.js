/* THEBot Werkstatt: 3D-Garage im Stil von LS Customs.
   Wird von index.html nachgeladen, sobald man in der Garage ein Auto antippt.
   Das 3D-Modell baut autobau.js mit Three.js aus Formeln (kein Foto, kein fertiges Modell): jedes Modell bekommt aus Klasse, Marke und Name eine eigene Form.
   Gekauft wird über den Bot: die App schickt "-werkstatt kaufen ..." und der Bot bucht nur vom Hauptkonto ab. */
(function () {
  "use strict";
  if (window.Werkstatt) return;
  var A = window.WerkstattApp; // Brücke zur App (daten, befehl, busy, meld, hinweis), setzt index.html
  if (!A) return;
  var SKRIPT = (document.currentScript && document.currentScript.src) || "";
  var BASIS = SKRIPT.replace(/[^\/]*$/, "");

  /* ---------- Welche Karosserie zu welchem Auto gehört (die Formen selbst stehen in autobau.js) ---------- */
  var KLASSEN = { "Kleinwagen": "klein", "Kompaktklasse": "kompakt", "Mittelklasse": "sedan", "Obere Mittelklasse": "sedan", "Oberklasse": "lux", "Luxusklasse": "lux", "SUV": "suv", "Sportwagen": "sport", "Supersportwagen": "super", "Hypercar": "hyper", "Sonderfahrzeug": "sport" };
  function archVon(car) {
    var n = String(car.name || "").toLowerCase();
    if (/lebkuchen|k[aä]fero/.test(n)) return "klein";
    if (/pullmann/.test(n)) return "suv";
    if (/rentier/.test(n)) return "sport";
    if (/schlitten/.test(n)) return "hyper";
    if (/bolid[eo]/.test(n)) return "proto";
    if (/pokal/.test(n)) return "super";
    return KLASSEN[car.klasse] || "sedan";
  }
  var TEIL_REIHE = ["motor", "farbe", "felgen", "spoiler", "bodykit", "auspuff", "fahrwerk", "neon"];
  var FINISH = ["Serie", "Metallic", "Matt", "Chrom"];

  function variantVon(car) { // kleine Abwechslung innerhalb einer Klasse (z. B. Serienfelge), aus der Auto-Kennung gerechnet
    var t = String(car.id || car.name || ""), h = 0, i;
    for (i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 9973;
    return h % 3;
  }
  function skriptLaden(url, fertig, fehler) {
    var s = document.createElement("script");
    s.src = url; s.onload = fertig; s.onerror = fehler;
    document.head.appendChild(s);
  }
  function laden(fertig, fehler) { // Three.js und der Autobau werden erst jetzt geladen
    var los = function () { if (!window.THREE) { fehler(); return; } skriptLaden(BASIS + "autobau.js", function () { if (!window.AutoBau) { fehler(); return; } window.AutoBau.init(window.THREE); fertig(); }, fehler); };
    if (window.AutoBau && window.THREE) { window.AutoBau.init(window.THREE); fertig(); return; }
    if (window.THREE) { los(); return; }
    skriptLaden(BASIS + "three.min.js", los, fehler);
  }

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
    ".wk-lade{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted,#8aa0bf);font-size:14px;text-align:center;padding:20px;pointer-events:none}" +
    ".wk-bau{position:absolute;left:50%;top:44px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:rgba(5,8,15,.78);border:1px solid var(--line,#1b2b45);font-size:12px;color:var(--muted,#8aa0bf);pointer-events:none;white-space:nowrap}";

  var S = null; // Zustand der offenen Werkstatt
  var offen = false, buehne = null, root = null, baut = 0;

  function el(t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; }
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); };
  var zahl = function (n) { return Number(n || 0).toLocaleString("de-DE"); };
  var kurz = function (n) { n = Number(n || 0); var a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(2).replace(".", ",") + " Mrd" : a >= 1e6 ? (n / 1e6).toFixed(2).replace(".", ",") + " Mio" : a >= 1e4 ? Math.round(n / 1e3) + " Tsd" : zahl(Math.round(n)); };

  function daten() { var d = A.daten(); return d || null; }
  function autos() { if (S && S.show) return S.show.l; var d = daten(); return (d && d.inventar && d.inventar.autos) || []; }
  function auto() { var l = autos(); for (var i = 0; i < l.length; i++) if (l[i].nr === S.nr) return l[i]; return null; }
  function wk() { var d = daten(); return d && ((d.inventar && d.inventar.werkstatt) || d.werkstatt) || null; } // der Bot legt es im Inventar ab
  function katalog() { var w = wk(); return w && w.katalog; }
  function bank() { var w = wk(); return (w && w.hauptkonto) || 0; }
  function preisVon(car, kat, teil, stufe) { if (stufe === (car.teile[teil] || 0) && car.kosten && car.kosten[teil] > 0) return car.kosten[teil]; var b = kat.teile[teil].stufen[stufe].b; return Math.max(1, Math.round(car.preis * b * kat.faktor)); }

  // Optik, die gerade gezeigt wird: Spielstand, darüber lokale Änderungen (bis der Bot sie bestätigt) und darüber die Vorschau
  function spec() {
    if (S && S.show) { var c = auto(); if (!c) return null; return { arch: archVon(c), variant: variantVon(c), name: c.name, klasse: c.klasse, farbe: c.farbe, lack: 0, felgen: 0, spoiler: 0, bodykit: 0, auspuff: 0, fahrwerk: 0, motor: 0, neon: "" }; }
    var car = auto(), kat = katalog(); if (!car || !kat) return null;
    var t = car.teile, l = car.look || {}, o = S.lokal[car.nr] || {}, v = S.vor || {};
    var pv = function (teil) { return v.teil === teil && v.stufe ? Math.max(v.stufe, t[teil] || 0) : null; }; // Vorschau einer noch nicht gekauften Stufe
    var wahl = function (k) { return o[k] != null ? o[k] : l[k]; };
    var farbeId = v.farbe || wahl("farbe") || car.std;
    var finish = v.lack != null ? v.lack : (pv("farbe") != null ? pv("farbe") : wahl("lack"));
    var s = {
      arch: archVon(car), variant: variantVon(car), name: String(car.name || ""), klasse: String(car.klasse || ""), farbe: (kat.farben[farbeId] || kat.farben[car.std] || { h: "#888888" }).h, lack: Math.max(0, finish | 0),
      felgen: pv("felgen") != null ? pv("felgen") : wahl("felgen") | 0, spoiler: pv("spoiler") != null ? pv("spoiler") : wahl("spoiler") | 0,
      bodykit: pv("bodykit") != null ? pv("bodykit") : t.bodykit | 0, auspuff: pv("auspuff") != null ? pv("auspuff") : t.auspuff | 0,
      fahrwerk: pv("fahrwerk") != null ? pv("fahrwerk") : t.fahrwerk | 0, motor: pv("motor") != null ? pv("motor") : t.motor | 0, neon: ""
    };
    var nId = v.neon || wahl("neon") || "blau";
    if (t.neon > 0 || v.neon || v.teil === "neon") s.neon = (kat.farben[nId] || kat.farben.blau).h;
    return s;
  }
  function bauAnzeige(an) {
    if (!root) return; var b = root.querySelector(".wk-bau");
    if (an && !b) { b = el("div", "wk-bau", "⚙️ Auto wird gebaut …"); var st = root.querySelector(".wk-stage"); if (st) st.appendChild(b); }
    else if (!an && b) b.remove();
  }
  function zeichne() {
    var sp = spec(); if (!sp || !buehne) return;
    var key = JSON.stringify(sp) + "|" + S.nr; if (key === S.zuletzt) return; S.zuletzt = key;
    var tok = S.bauTok = (S.bauTok || 0) + 1, erstes = !buehne.auto, B = buehne;
    bauAnzeige(true);
    window.AutoBau.bauen(sp, function (g, err) {
      if (!offen || buehne !== B || tok !== S.bauTok) { if (g) window.AutoBau.freimachen(g); if (offen && buehne === B && tok === S.bauTok) bauAnzeige(false); return; }
      bauAnzeige(false);
      var l = root && root.querySelector(".wk-lade");
      if (err || !g) { if (window.console) console.error("Werkstatt 3D", err); if (l) l.textContent = "Dieses Auto konnte nicht aufgebaut werden. Das Tuning unten funktioniert trotzdem."; return; }
      B.setAuto(g); if (erstes || S.gebautNr !== S.nr) B.kamera("dreiviertel"); S.gebautNr = S.nr;
      if (l) l.remove();
    });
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
  function alles() { if (S && S.show) { showKopf(); return; } kopf(); tabs(); liste(); fuss(); }

  /* ---------- Owner-Ansicht: alle Fahrzeuge des Katalogs ansehen (kein Kauf, kein Tuning) ---------- */
  var SHOW_FARBEN = ["#c4161c", "#1f4fd0", "#f2f2f2", "#121212", "#b8bcc4", "#ffd400", "#1f9d4c", "#ff7a00", "#0b2a5a", "#7a2fd0"];
  var KLASSEN = ["Alle", "Kleinwagen", "Kompaktklasse", "Mittelklasse", "Obere Mittelklasse", "Oberklasse", "Luxusklasse", "SUV", "Sportwagen", "Supersportwagen", "Hypercar"];
  function showFiltern() {
    var f = S.show.filter, l = S.show.alle.filter(function (c) { return f === "Alle" || c.klasse === f; });
    S.show.l = l; if (!l.some(function (c) { return c.nr === S.nr; }) && l.length) S.nr = l[0].nr;
  }
  function showKopf() {
    var car = auto(); if (!car || !root) return;
    var l = autos(), i = l.findIndex(function (a) { return a.nr === S.nr; });
    root.querySelector(".wk-t").innerHTML = "<b>" + esc(car.name) + "</b><small>" + esc(car.klasse) + " · " + (i + 1) + " von " + l.length + "</small>";
    root.querySelector(".wk-bank").innerHTML = "👑 Owner<b>Alle Autos</b>";
    root.querySelector(".wk-bonus").innerHTML = "💰 <i>" + kurz(car.preis) + " ₵</i> Neupreis";
    root.querySelector(".wk-prev").style.visibility = l.length > 1 ? "" : "hidden"; root.querySelector(".wk-next").style.visibility = l.length > 1 ? "" : "hidden";
    root.querySelector(".wk-tabs").innerHTML = KLASSEN.map(function (k) { var n = k === "Alle" ? S.show.alle.length : S.show.alle.filter(function (c) { return c.klasse === k; }).length; return n ? '<button type="button" data-kl="' + esc(k) + '" class="' + (S.show.filter === k ? "an" : "") + '">' + esc(k) + "<small>" + n + "</small></button>" : ""; }).join("");
    root.querySelector(".wk-list").innerHTML = '<p class="wk-h">Owner-Ansicht</p><p style="margin:0 0 8px;font-size:14px;line-height:1.45">Hier siehst du jedes Fahrzeug aus dem Autohaus in 3D, ohne es zu besitzen. Mit ‹ und › blätterst du, oben filterst du nach Klasse. Kaufen und Tunen geht hier nicht.</p>';
    root.querySelector(".wk-foot").innerHTML = '<div class="wk-fi"><b>' + esc(car.name) + "</b><small>" + esc(car.klasse) + "</small></div>";
  }
  function showroom(liste) {
    if (offen || !liste || !liste.length) return;
    var alle = liste.map(function (c, i) { return { nr: i + 1, id: c.name, name: c.name, klasse: c.klasse, preis: c.preis || 0, farbe: SHOW_FARBEN[(i * 7 + 3) % SHOW_FARBEN.length], teile: {}, look: {} }; });
    oeffnen(1, { alle: alle, l: alle, filter: "Alle" });
  }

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
    if (!offen || !S || S.show) return;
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
    if (S.show) {
      if (b.id === "wkZu") { schliessen(true); return; }
      if (b.dataset.kl) { S.show.filter = b.dataset.kl; showFiltern(); alles(); zeichne(); if (buehne && buehne.auto) buehne.kamera("dreiviertel"); return; }
      if (b.classList.contains("wk-prev") || b.classList.contains("wk-next")) {
        var l0 = autos(), i0 = l0.findIndex(function (a) { return a.nr === S.nr; }), n0 = (i0 + (b.classList.contains("wk-next") ? 1 : l0.length - 1)) % l0.length;
        S.nr = l0[n0].nr; alles(); zeichne(); return;
      }
      if (b.dataset.cam) { if (buehne && buehne.auto) buehne.kamera(b.dataset.cam); return; }
      return;
    }
    var car = auto(), kat = katalog(); if (!car || !kat) return;
    if (b.dataset.tab) { S.tab = b.dataset.tab; S.vor = null; tabs(); liste(); fuss(); zeichne(); var an = root.querySelector(".wk-tabs .an"); if (an && an.scrollIntoView) an.scrollIntoView({ inline: "center", block: "nearest" }); return; }
    if (b.id === "wkZu") { schliessen(true); return; }
    if (b.classList.contains("wk-prev") || b.classList.contains("wk-next")) {
      var l = autos(), i = l.findIndex(function (a) { return a.nr === S.nr; }), n = (i + (b.classList.contains("wk-next") ? 1 : l.length - 1)) % l.length;
      S.nr = l[n].nr; S.vor = null; S.warte = null; alles(); zeichne(); if (buehne && buehne.auto) buehne.kamera("dreiviertel"); return;
    }
    if (b.dataset.cam) { if (buehne && buehne.auto) buehne.kamera(b.dataset.cam); return; }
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

  function oeffnen(nr, show) {
    if (offen) return;
    if (!show && !wk()) { A.hinweis && A.hinweis("Die Werkstatt braucht den neuesten Bot-Stand (Owner: -update). Danach in der App aktualisieren."); return; }
    if (!document.getElementById("wkCss")) { var st = el("style"); st.id = "wkCss"; st.textContent = CSS; document.head.appendChild(st); }
    S = { nr: nr, tab: "motor", vor: null, lokal: {}, lokalT: {}, queue: [], warte: null, zuletzt: "", show: show || null };
    root = el("div", "wk");
    root.setAttribute("role", "dialog"); root.setAttribute("aria-label", show ? "Alle Autos" : "Werkstatt");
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
        buehne = new window.AutoBau.Buehne(root.querySelector("canvas")); buehne.start(); zeichne();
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

  window.Werkstatt = { oeffnen: oeffnen, showroom: showroom, schliessen: function () { schliessen(true); }, istOffen: function () { return offen; }, aktualisiere: wirdAktuell, _archVon: archVon, _spec: spec };
})();
