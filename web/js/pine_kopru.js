// Pine köprüsü: .pine dosyalarını bizim gösterge sistemine bağlar.
// Hesap pine_isci.js'de (PineTS) yapılır; buradaki kod sonucu ciz.* komutlarına çevirir.
import { girdi, tekrarSiniri } from "./gosterge_api.js";
import { TF } from "./yardim.js";

let isci = null, sayac = 0;
const bekleyen = new Map();
function iste(mesaj, sure = 120000) {
  if (!isci) {
    isci = new Worker("/js/pine_isci.js", { type: "module" });
    isci.onmessage = ({ data }) => { const b = bekleyen.get(data.id); if (!b) return; bekleyen.delete(data.id); clearTimeout(b.z); data.tamam ? b.coz(data.sonuc) : b.red(Object.assign(new Error(data.hata.mesaj), { pineSatir: data.hata.satir, pineSutun: data.hata.sutun })); };
    isci.onerror = e => { for (const b of bekleyen.values()) b.red(new Error("Pine çalıştırıcısı çöktü: " + (e.message || ""))); bekleyen.clear(); isci = null; };
  }
  const id = ++sayac;
  return new Promise((coz, red) => {
    const z = setTimeout(() => {
      // Yavaş kod işçiyi meşgul tutmaya devam ediyor, arkasındaki bütün Pine göstergeleri kilitleniyordu: işçi durdurulur,
      // bekleyenler reddedilir (bir sonraki hesapta yeni işçiyle yeniden denenir) (R7)
      isci?.terminate(); isci = null;
      for (const [k, b] of bekleyen) { clearTimeout(b.z); if (k !== id) b.red(new Error("Pine çalıştırıcısı yeniden başlatıldı")); }
      bekleyen.clear();
      red(new Error(`Pine hesabı ${Math.round(sure / 1000)} saniyede bitmedi; çalıştırıcı durduruldu`));
    }, sure);
    bekleyen.set(id, { coz, red, z }); isci.postMessage({ ...mesaj, id });
  });
}

// Bizim zaman dilimi kodu <-> Pine zaman dilimi
export function bizdenPine(k) {
  const m = String(k || "").match(/^(\d+)([smhdwM])$/); if (!m) return "60";
  const n = +m[1];
  return { s: n + "S", m: String(n), h: String(n * 60), d: n === 1 ? "D" : n + "D", w: n === 1 ? "W" : n + "W", M: n === 1 ? "M" : n + "M" }[m[2]];
}
function pinedenBize(t) {
  const m = String(t || "").toUpperCase().match(/^(\d*)([SDWM]?)$/); if (!m || !t) return "";
  const n = m[1] ? +m[1] : 1, b = m[2];
  return b === "S" ? n + "s" : b === "D" ? n + "d" : b === "W" ? n + "w" : b === "M" ? n + "M" : n % 60 === 0 ? n / 60 + "h" : n + "m";
}
// Pine rengi (#RRGGBBAA) <-> bizim renk seçici
const pineRenkten = r => { const m = String(r || "").match(/^#([0-9a-f]{6})([0-9a-f]{2})$/i); if (!m) return r; const a = parseInt(m[2], 16) / 255; return a >= 0.999 ? "#" + m[1] : `rgba(${parseInt(m[1].slice(0, 2), 16)},${parseInt(m[1].slice(2, 4), 16)},${parseInt(m[1].slice(4, 6), 16)},${+a.toFixed(3)})`; };
const pineRengine = r => { const m = String(r || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/); if (!m) return r; const h = x => (+x).toString(16).padStart(2, "0"); return `#${h(m[1])}${h(m[2])}${h(m[3])}${h(Math.round((m[4] == null ? 1 : +m[4]) * 255))}`; };

// Pine girdi bilgisinden bizim girdi tanımları
function girdileriCevir(meta) {
  const g = {};
  for (const x of meta) {
    const ad = x.title || x.name || x.varId || x.id, o = { grup: x.group, ipucu: x.tooltip, pine: x };
    const sec = Array.isArray(x.options) && x.options.length ? x.options.map(v => [v, String(v)]) : null;
    let d;
    switch (x.type) {
      case "int": d = sec ? girdi.secim(x.defval, sec, ad, o) : girdi.sayi(x.defval, ad, { ...o, min: x.minval, max: x.maxval, adim: x.step || 1 }); break;
      case "float": case "price": d = sec ? girdi.secim(x.defval, sec, ad, o) : girdi.ondalik(x.defval, ad, { ...o, min: x.minval, max: x.maxval, adim: x.step || 0.1 }); break;
      case "bool": d = girdi.onay(!!x.defval, ad, o); break;
      case "source": d = girdi.kaynak(String(x.defval || "close"), ad, o); break;
      case "color": d = girdi.renk(pineRenkten(x.defval), ad, o); break;
      case "timeframe": d = girdi.zaman(pinedenBize(x.defval), ad, o); break;
      case "symbol": d = girdi.sembol(String(x.defval || "").replace(/^[^:]*:/, ""), ad, o); break;
      case "enum": case "string": d = sec ? girdi.secim(x.defval, sec, ad, o) : girdi.yazi(x.defval ?? "", ad, o); break;
      default: d = girdi.yazi(x.defval ?? "", ad, o);
    }
    g[x.id] = d;
  }
  return g;
}
// Bizim girdi değerlerinden PineTS'e verilecek değerler
function pineGirdileri(t, g) {
  const o = {};
  for (const [id, d] of Object.entries(t.girdiler)) {
    let v = g["_" + id] ?? d.v;
    if (d.tip === "renk") v = pineRengine(v);
    else if (d.tip === "secim" && ["int", "float", "price"].includes(d.pine?.type) && typeof v === "string" && v.trim() !== "" && !Number.isNaN(+v)) v = +v;  // seçim kutusu metin veriyordu (R13)
    else if (d.tip === "zaman") v = v ? bizdenPine(v) : "";
    else if (d.tip === "sembol" && v && d.pine?.defval && String(d.pine.defval).includes(":") && !String(v).includes(":")) v = String(d.pine.defval).split(":")[0] + ":" + v;
    o[id] = v;
  }
  return o;
}

// Bir .pine dosyasından gösterge tanımı
export async function pineTanimi(yol, kod) {
  const b = await iste({ tip: "tanit", kod }, 30000);
  const t = {
    ad: b.baslik, kisa: b.kisa, panel: b.overlay ? "ana" : "alt", kategori: yol.startsWith("benim/") ? "benim" : "diger", hassasiyet: b.overlay ? "fiyat" : 2,
    pine: true, kod, strateji: b.strateji, girdiler: girdileriCevir(b.girdiler || []),
    pineAlarmlar: [...new Set([...(/\balert\s*\(/.test(kod.replace(/alertcondition/g, "")) ? ["alert()"] : []),
      ...[...kod.matchAll(/alertcondition\s*\([^)]*?title\s*=\s*["']([^"']+)["']/g)].map(x => x[1])])],
    hesap: bg => pineHesap(t, bg),
  };
  return t;
}

// ---------- Hesap: önbellek + aralıklı yeniden hesap ----------
const durumlar = new WeakMap();
async function pineHesap(t, b) {
  const orn = b.orn, m = b.mum, n = m.n; if (!n) return;
  let d = durumlar.get(orn); if (!d) { d = {}; durumlar.set(orn, d); }
  const girdiler = pineGirdileri(t, b.g);
  const yapi = JSON.stringify([t.kod.length, t.kod.slice(0, 200), girdiler, b.sembol.ad, b.tf.kod, n, m.time[0], m.time[n - 1]]);
  const benimYapi = yapi;
  const calistir = () => {
    const mumlar = Array.from({ length: n }, (_, i) => ({ openTime: m.time[i], open: m.open[i], high: m.high[i], low: m.low[i], close: m.close[i], volume: m.volume[i], closeTime: m.time[i] + (b.tf.ms || 6e4), quoteAssetVolume: 0, numberOfTrades: 0, takerBuyBaseAssetVolume: 0, takerBuyQuoteAssetVolume: 0, ignore: 0 }));
    const is = iste({ tip: "calistir", kod: t.kod, girdi: girdiler, mumlar, sembol: b.sembol, tf: b.tf.kod, pineTf: bizdenPine(b.tf.kod), sinir: orn.h.tekrar ? tekrarSiniri(orn.h, m.time[n - 1]) : null, saatDilimi: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then(s => { if (d.calisanYapi === benimYapi) { d.sonuc = s; d.hata = null; d.sure = s.sure; } return s; }, e => { if (d.calisanYapi === benimYapi) d.hata = e; throw e; })  // geç gelen eski sonuç yok sayılır (R6)
      .finally(() => { if (d.calisiyor === is) d.calisiyor = null; d.son = Date.now(); });
    d.calisiyor = is; d.calisanYapi = yapi;
    return is;
  };
  if (d.yapi !== yapi) {
    // Yeni mum, yeni sembol ya da girdi değişti: hemen hesapla ve bekle
    d.yapi = yapi;
    if (!(d.calisiyor && d.calisanYapi === yapi)) await calistir().catch(() => {}); else await d.calisiyor.catch(() => {});
  } else if (!d.calisiyor && Date.now() - (d.son || 0) > Math.max(1000, (d.sure || 0) * 3)) {
    // Yalnızca son mumun fiyatı değişti: arka planda hesapla, bitince grafiği yenile
    calistir().then(() => orn.h.uyg.gostergeler.guncelle(orn.h, orn, false), () => {});
  }
  if (d.hata && !d.sonuc) throw d.hata;
  if (d.hata) throw d.hata;
  if (d.sonuc) cevir(d.sonuc, b, orn);
}

// ---------- PineTS çıktısı -> ciz.* ----------
const STIL = { style_line: "cizgi", style_linebr: "cizgiKirik", style_stepline: "adim", style_stepline_diamond: "adim", style_steplinebr: "adim", style_histogram: "histogram", style_columns: "sutun", style_circles: "daire", style_cross: "arti", style_area: "alan", style_areabr: "alanKirik" };
const CIZGI_STIL = { solid: "duz", dotted: "noktali", dashed: "kesik", style_solid: "duz", style_dotted: "noktali", style_dashed: "kesik", style_arrow_left: "duz", style_arrow_right: "duz", style_arrow_both: "duz" };
const SEKIL = { shape_triangle_up: "ucgenYukari", shape_triangle_down: "ucgenAsagi", shape_circle: "daire", shape_square: "kare", shape_diamond: "elmas", shape_xcross: "carpi", shape_cross: "arti", shape_flag: "bayrak", shape_arrow_up: "okYukari", shape_arrow_down: "okAsagi", shape_label_up: "etiketYukari", shape_label_down: "etiketAsagi" };
const KONUM = { AboveBar: "ust", BelowBar: "alt", Top: "grafikUstu", Bottom: "grafikAlti", Absolute: "fiyat", abovebar: "ust", belowbar: "alt", top: "grafikUstu", bottom: "grafikAlti", absolute: "fiyat" };
const BOYUT = { tiny: "kucuk", small: "kucuk", normal: "normal", large: "buyuk", huge: "cokBuyuk", auto: "normal" };
const YAZI_BOYUT = { tiny: 9, small: 10, normal: 12, large: 15, huge: 19, auto: 12 };
const ETIKET_STIL = { style_label_down: "asagi", style_label_up: "yukari", style_label_left: "sol", style_label_right: "sag", style_label_center: "orta", style_none: "yok", style_text_outline: "yok", style_label_lower_left: "asagi", style_label_lower_right: "asagi", style_label_upper_left: "yukari", style_label_upper_right: "yukari" };
const ETIKET_SEKIL = { style_arrowup: "▲", style_arrowdown: "▼", style_triangleup: "▲", style_triangledown: "▼", style_circle: "●", style_square: "■", style_diamond: "◆", style_xcross: "✕", style_cross: "✚", style_flag: "⚑" };
const TABLO_KONUM = { top_left: "solUst", top_center: "ortaUst", top_right: "sagUst", middle_left: "solOrta", middle_center: "orta", middle_right: "sagOrta", bottom_left: "solAlt", bottom_center: "ortaAlt", bottom_right: "sagAlt" };
const UZAT = { none: "yok", right: "sag", left: "sol", both: "ikisi", r: "sag", l: "sol", b: "ikisi", n: "yok" };
const renkCoz = r => (r == null || r === "" ? null : pineRenkten(r));
const sayiCoz = v => (v == null || typeof v === "boolean" || Number.isNaN(+v) ? NaN : +v);

function cevir(s, b, orn) {
  const { ciz, mum } = b, n = mum.n, P = s.plots || {};
  const sira = new Map(mum.time.map((t, i) => [t, i]));
  const hiza = veri => { const o = new Array(n).fill(null); (veri || []).forEach((x, j) => { const i = sira.get(x.time) ?? (veri.length === n ? j : null); if (i != null) o[i] = x; }); return o; };
  const tutamaclar = {}, dolgular = [];
  for (const [anahtar, p] of Object.entries(P)) {
    if (anahtar.startsWith("__")) continue;
    const o = p.options || {}, st = o.style || "style_line", ad = p.title || anahtar, satirlar = hiza(p.data);
    const degerler = satirlar.map(x => (x ? x.value : null));
    // color=na: o çubukta çizgi yok (saydam). Mavi yalnızca hiç renk verilmediğinde (R14)
    const naRenk = r => r === null || r === "na" || (typeof r === "number" && Number.isNaN(r));
    const renkler = satirlar.map(x => { const verildi = x?.options && "color" in x.options; const r = verildi ? x.options.color : o.color; return (verildi || "color" in o) && naRenk(r) ? "rgba(0,0,0,0)" : renkCoz(r); });
    const gizli = o.display === "none";
    if (st === "fill") { dolgular.push({ p, ad, renkler }); continue; }
    if (st === "hline") { tutamaclar[anahtar] = ciz.yatay(sayiCoz(degerler.find(v => v != null)), { ad, renk: renkCoz(o.color) || "#787B86", kalinlik: o.linewidth || 1, cizgiStil: CIZGI_STIL[o.linestyle] || "kesik" }); continue; }
    if (st === "background") { ciz.arkaplan(renkler.map((r, i) => (degerler[i] === null || degerler[i] === false ? null : r))); continue; }
    if (st === "barcolor") { ciz.mumRengi(renkler.map((r, i) => (degerler[i] === null || degerler[i] === false ? null : r))); continue; }
    if (st === "shape" || st === "char" || st === "arrow") {
      const konum = KONUM[o.location] || "ust";
      if (st === "arrow") { ciz.ok(degerler.map(sayiCoz), { ad, renk: renkler }); continue; }
      ciz.sekil(degerler.map(v => (konum === "fiyat" ? sayiCoz(v) : v === true || (typeof v === "number" && v !== 0 && !Number.isNaN(v)))), {
        ad, sekil: SEKIL[o.shape] || "daire", karakter: st === "char" ? (o.char || "★") : undefined, konum, renk: renkler, boyut: BOYUT[o.size] || "normal",
        yazi: o.text || undefined, yaziRenk: renkCoz(o.textcolor), kayma: o.offset || 0,
      });
      continue;
    }
    if (degerler.some(v => Array.isArray(v))) { // plotcandle / plotbar
      ciz.serbest((ctx, y) => {
        for (let i = y.gorunur.bas; i <= y.gorunur.son; i++) {
          const v = degerler[i]; if (!Array.isArray(v) || v.some(x => x == null)) continue;
          const [ao, ay, ad2, ak] = v.map(Number), x = y.x(i), w = Math.max(1, y.cubuk.gapBar);
          ctx.fillStyle = renkler[i] || (ak >= ao ? "#089981" : "#F23645");
          ctx.fillRect(Math.round(x) - 0.5, y.y(ay), 1, y.y(ad2) - y.y(ay));
          ctx.fillRect(Math.round(x - w / 2), Math.min(y.y(ao), y.y(ak)), w, Math.max(1, Math.abs(y.y(ak) - y.y(ao))));
        }
      });
      continue;
    }
    tutamaclar[anahtar] = ciz.cizgi(degerler.map(sayiCoz), {
      ad, stil: STIL[st] || "cizgi", renk: renkler, kalinlik: o.linewidth || 1, kayma: o.offset || 0, taban: o.histbase ?? 0,
      gorunmez: gizli, goster: !gizli, cizgiStil: CIZGI_STIL[o.linestyle] || "duz",
    });
  }
  for (const { p, ad, renkler } of dolgular) {
    const a = tutamaclar[p.plot1 ?? p.options?.plot1], c = tutamaclar[p.plot2 ?? p.options?.plot2];
    if (a && c) ciz.dolgu(a, c, renkler, { ad });
  }

  // Çizim nesneleri (label, line, box, table, polyline, linefill)
  const nesneler = k => (P[k]?.data?.at(-1)?.value || []).filter(x => x && !x._deleted);
  const x = (v, xloc) => (xloc === "bt" || xloc === "bar_time" ? { zaman: v } : { i: v });
  for (const e of nesneler("__labels__")) {
    const nok = x(e.x, e.xloc), yer = e.yloc === "ab" || e.yloc === "abovebar" ? { konum: "ust" } : e.yloc === "bl" || e.yloc === "belowbar" ? { konum: "alt" } : { fiyat: e.y };
    const sekil = ETIKET_SEKIL[e.style], bg = renkCoz(e.color);
    if (sekil) ciz.etiket({ ...nok, ...yer, yazi: sekil + (e.text ? "\n" + e.text : ""), stil: "yok", renk: null, yaziRenk: bg || "#2962FF", boyut: YAZI_BOYUT[e.size] || 12 });
    else ciz.etiket({ ...nok, ...yer, yazi: e.text ?? "", stil: ETIKET_STIL[e.style] || "asagi", renk: bg && !/00$/i.test(e.color || "") ? bg : null, yaziRenk: renkCoz(e.textcolor) || "#FFFFFF", boyut: YAZI_BOYUT[e.size] || 12 });
  }
  const cizgiler = nesneler("__lines__");
  for (const l of cizgiler) {
    const bt = l.xloc === "bt" || l.xloc === "bar_time";
    ciz.cizgiNesnesi({ ...(bt ? { z1: l.x1, z2: l.x2 } : { x1: l.x1, x2: l.x2 }), y1: l.y1, y2: l.y2, renk: renkCoz(l.color) || "#2962FF", kalinlik: l.width || 1, cizgiStil: CIZGI_STIL[l.style] || "duz", uzat: UZAT[l.extend] || "yok" });
  }
  for (const k of nesneler("__boxes__")) {
    const bt = k.xloc === "bt" || k.xloc === "bar_time";
    ciz.kutu({ ...(bt ? { zSol: k.left, zSag: k.right } : { sol: k.left, sag: k.right }), ust: k.top, alt: k.bottom, renk: renkCoz(k.border_color), kalinlik: k.border_width ?? 1, cizgiStil: CIZGI_STIL[k.border_style] || "duz",
      dolgu: renkCoz(k.bgcolor), yazi: k.text || "", yaziRenk: renkCoz(k.text_color) || "#d1d4dc", yaziBoyut: YAZI_BOYUT[k.text_size] || 12, yaziHiza: { left: "sol", right: "sag" }[k.text_halign] || "orta", sagUzat: k.extend === "right" || k.extend === "both" });
  }
  for (const t of nesneler("__tables__")) {
    const hucreler = (t.cells || []).map(satir => (satir || []).map(c => (c ? { yazi: c.text ?? "", renk: renkCoz(c.text_color), arka: renkCoz(c.bgcolor), hiza: { left: "sol", right: "sag" }[c.text_halign] } : "")));
    ciz.tablo({ konum: TABLO_KONUM[t.position] || "sagUst", hucreler, arka: renkCoz(t.bgcolor) || "rgba(0,0,0,0)", kenar: renkCoz(t.frame_color || t.border_color) || null, yaziBoyut: 12 });
  }
  for (const pl of nesneler("__polylines__")) {
    const noktalar = (pl.points || []).map(p => (pl.xloc === "bt" ? { zaman: p.time, fiyat: p.price } : { i: p.index, fiyat: p.price }));
    ciz.cokluCizgi(noktalar, { renk: renkCoz(pl.line_color) || "#2962FF", kalinlik: pl.line_width || 1, cizgiStil: CIZGI_STIL[pl.line_style] || "duz", kapali: !!pl.closed, dolgu: renkCoz(pl.fill_color) });
  }
  const cizgiBul = r => (r && typeof r === "object" ? cizgiler.find(l => l.id === r.id) || r : cizgiler.find(l => l.id === r));
  for (const lf of nesneler("__linefills__")) {
    const a = cizgiBul(lf.line1), c = cizgiBul(lf.line2); if (!a || !c) continue;
    const bt = a.xloc === "bt";
    const nk = (xx, yy) => (bt ? { zaman: xx, fiyat: yy } : { i: xx, fiyat: yy });
    ciz.cokluCizgi([nk(a.x1, a.y1), nk(a.x2, a.y2), nk(c.x2, c.y2), nk(c.x1, c.y1)], { renk: "rgba(0,0,0,0)", kalinlik: 0, kapali: true, dolgu: renkCoz(lf.color) });
  }

  // alert(): yalnızca canlı (son) mumda gelir
  const son = n - 1;
  for (const a of s.alerts || []) {
    const mesaj = a.message ?? a.msg ?? a.text ?? String(a);
    // Anahtar mesaj metni olunca fiyat içeren alert() hiç kurulamıyordu: alertcondition başlığı ya da tek "alert()" anahtarı (R23)
    const anahtar = a.title ? String(a.title) : "alert()";
    ciz.alarm(Array.from({ length: n }, (_, i) => i === son), mesaj, { anahtar });
  }
  // Strateji: işlem sayısı tabloda
  if (b.orn && s.uyarilar?.length) orn.uyarilar = s.uyarilar;
}
