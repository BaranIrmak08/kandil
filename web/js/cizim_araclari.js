// Bütün çizim araçlarının tanımları. Her araç kendi şekillerini (çizgi, çokgen, yazı...) kendi ayarlarıyla çizer.
// KLineChart'a "tv_" önekiyle kaydedilir. Noktalar: zaman damgası + fiyat; koordinatlar piksel.
import { trMetin } from "./yardim.js";
import { hexRgba } from "./pencere.js";

const SAYDAM = "rgba(0,0,0,0)";
const KESIK = { solid: [1, 0], dashed: [6, 4], dotted: [1.5, 3] };
const UZAK = 20000;

// ---------- Şekil yardımcıları ----------
export function cs(a, ek = {}) {
  const st = ek.stil || a.stil || "solid";
  return { style: st === "solid" ? "solid" : "dashed", size: ek.kalinlik ?? a.kalinlik ?? 1, color: ek.renk || a.renk, dashedValue: KESIK[st] || KESIK.dashed, smooth: false };
}
const L = (koord, st, olay = true) => ({ type: "line", attrs: { coordinates: koord }, styles: st, ignoreEvent: !olay });
const P = (koord, dolgu, kenar, olay = true) => ({
  type: "polygon", attrs: { coordinates: koord }, ignoreEvent: !olay,
  styles: { style: kenar ? "stroke_fill" : "fill", color: dolgu || SAYDAM, borderColor: kenar?.color || SAYDAM, borderSize: kenar?.size || 1, borderStyle: kenar?.style || "solid", borderDashedValue: kenar?.dashedValue || [2, 2] },
});
const C = (x, y, r, dolgu, kenar, olay = true) => ({
  type: "circle", attrs: { x, y, r: Math.max(0, r) }, ignoreEvent: !olay,
  styles: { style: kenar ? (dolgu ? "stroke_fill" : "stroke") : "fill", color: dolgu || SAYDAM, borderColor: kenar?.color || SAYDAM, borderSize: kenar?.size || 1, borderStyle: kenar?.style || "solid", borderDashedValue: kenar?.dashedValue || [2, 2] },
});
function T(x, y, text, o = {}) {
  const yaziTipi = o.italik ? (o.kalin ? "italic bold" : "italic") : o.kalin ? "bold" : "normal";
  return {
    type: "text", attrs: { x, y, text: String(text), align: o.align || "left", baseline: o.baseline || "bottom" }, ignoreEvent: !o.olay,
    styles: { style: "fill", color: o.renk || "#d1d4dc", size: o.boyut || 12, weight: yaziTipi, family: "-apple-system, 'Trebuchet MS', Roboto, sans-serif",
      backgroundColor: o.bg || SAYDAM, borderColor: o.kenar || SAYDAM, borderSize: o.kenar ? 1 : 0, borderRadius: o.yaricap ?? 3, borderStyle: "solid", borderDashedValue: [2, 2],
      paddingLeft: o.pad ?? 0, paddingRight: o.pad ?? 0, paddingTop: o.padY ?? o.pad ?? 0, paddingBottom: o.padY ?? o.pad ?? 0 },
  };
}
const uz = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const orta = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
function uzat(a, b, sol, sag) {
  const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1;
  const ux = dx / n, uy = dy / n;
  return [sol ? { x: a.x - ux * UZAK, y: a.y - uy * UZAK } : a, sag ? { x: b.x + ux * UZAK, y: b.y + uy * UZAK } : b];
}
const yOn = (a, b, x) => (b.x === a.x ? a.y : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
function okBasi(a, b, boyut = 10) {
  const aci = Math.atan2(b.y - a.y, b.x - a.x);
  return [b, { x: b.x - boyut * Math.cos(aci - 0.45), y: b.y - boyut * Math.sin(aci - 0.45) }, { x: b.x - boyut * Math.cos(aci + 0.45), y: b.y - boyut * Math.sin(aci + 0.45) }];
}
function sure(ms) {
  // Önce gösterilen en küçük birime yuvarla, sonra böl: "1g 24s" gibi değerler çıkıyordu (Q12)
  const dk = Math.round(Math.abs(ms) / 6e4); if (dk < 60) return dk + "d";
  if (dk < 24 * 60) return Math.floor(dk / 60) + "s " + (dk % 60) + "d";
  const sa = Math.round(dk / 60); return Math.floor(sa / 24) + "g " + (sa % 24) + "s";
}
const isaret = v => (v > 0 ? "+" : v < 0 ? "−" : "");
function bezier(noktalar, adim = 40) {
  const out = [];
  for (let i = 0; i <= adim; i++) {
    const t = i / adim; let p = noktalar.slice();
    while (p.length > 1) p = p.slice(1).map((q, j) => ({ x: p[j].x + (q.x - p[j].x) * t, y: p[j].y + (q.y - p[j].y) * t }));
    out.push(p[0]);
  }
  return out;
}
function ucNoktadanCember(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const x = ((a.x ** 2 + a.y ** 2) * (b.y - c.y) + (b.x ** 2 + b.y ** 2) * (c.y - a.y) + (c.x ** 2 + c.y ** 2) * (a.y - b.y)) / d;
  const y = ((a.x ** 2 + a.y ** 2) * (c.x - b.x) + (b.x ** 2 + b.y ** 2) * (a.x - c.x) + (c.x ** 2 + c.y ** 2) * (b.x - a.x)) / d;
  return { x, y, r: Math.hypot(a.x - x, a.y - y) };
}

// ---------- Ortak ayar takımları ----------
const CIZGI = { renk: "#2962ff", kalinlik: 2, stil: "solid" };
const UZATMA = { solUzat: false, sagUzat: false };
const YAZI = { yazi: "", yaziRenk: "#d1d4dc", yaziBoyut: 14, kalin: false, italik: false };
const DOLGU = { dolgu: true, dolguRenk: "rgba(41,98,255,0.2)" };

const FIB_SEVIYE = [
  [0, "#787b86", true], [0.236, "#f23645", true], [0.382, "#ff9800", true], [0.5, "#4caf50", true], [0.618, "#089981", true],
  [0.786, "#00bcd4", true], [1, "#787b86", true], [1.618, "#2962ff", true], [2.618, "#f23645", true], [3.618, "#9c27b0", true], [4.236, "#e91e63", true],
  [1.272, "#ff9800", false], [1.414, "#4caf50", false], [2, "#089981", false], [2.272, "#00bcd4", false], [2.414, "#2962ff", false], [3, "#9c27b0", false], [3.272, "#e91e63", false], [4, "#787b86", false], [4.618, "#f23645", false], [-0.236, "#ff9800", false], [-0.618, "#4caf50", false],
].map(([deger, renk, acik]) => ({ deger, renk, acik }));
const seviyeler = (liste) => liste.map(([deger, renk, acik = true]) => ({ deger, renk, acik }));
const FIB_ZAMAN = seviyeler([[0, "#787b86"], [1, "#2962ff"], [2, "#2962ff"], [3, "#2962ff"], [5, "#2962ff"], [8, "#2962ff"], [13, "#2962ff"], [21, "#2962ff"], [34, "#2962ff"], [55, "#2962ff"], [89, "#2962ff"], [144, "#2962ff", false]]);
const FIB_DAIRE = seviyeler([[0.236, "#f23645"], [0.382, "#ff9800"], [0.5, "#4caf50"], [0.618, "#089981"], [0.786, "#00bcd4"], [1, "#787b86"], [1.618, "#2962ff"], [2.618, "#f23645"], [3.618, "#9c27b0"], [4.236, "#e91e63"]]);
const FIB_FAN = seviyeler([[0, "#787b86"], [0.25, "#f23645"], [0.382, "#ff9800"], [0.5, "#4caf50"], [0.618, "#089981"], [0.75, "#00bcd4"], [1, "#787b86"]]);
const GANN_FAN = seviyeler([[8, "#ff9800"], [4, "#4caf50"], [3, "#089981"], [2, "#00bcd4"], [1, "#2962ff"], [0.5, "#9c27b0"], [1 / 3, "#e91e63"], [0.25, "#f23645"], [0.125, "#ff9800"]]);
const GANN_KUTU = seviyeler([[0, "#787b86"], [0.25, "#ff9800"], [0.382, "#4caf50"], [0.5, "#089981"], [0.618, "#00bcd4"], [0.75, "#2962ff"], [1, "#787b86"]]);
const FIB_TREND_ZAMAN = seviyeler([[0, "#787b86"], [0.382, "#f23645"], [0.5, "#ff9800"], [0.618, "#4caf50"], [1, "#089981"], [1.382, "#00bcd4"], [1.618, "#2962ff"], [2, "#9c27b0"], [2.382, "#e91e63"], [2.618, "#f23645"], [3, "#ff9800"], [3.618, "#4caf50", false], [4.236, "#089981", false]]);
const CATAL = seviyeler([[0.25, "#ff9800", false], [0.382, "#4caf50", false], [0.5, "#089981", true], [0.618, "#00bcd4", false], [0.75, "#2962ff", false], [1, "#2962ff", true], [1.5, "#9c27b0", false], [1.75, "#e91e63", false], [2, "#f23645", false]]);
const FIB_AYAR = { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: FIB_SEVIYE, ters: false, fiyatlar: true, oranlar: true, oranYuzde: false, etiketSol: true, etiketUst: true, arkaplan: true, saydamlik: 0.12, solUzat: false, sagUzat: false, trendGoster: true, trendRenk: "#787b86" };

// Grafikten yardımcılar
// Noktanın mum sırası: kayıttan gelen noktalarda dataIndex olmayabilir, zaman damgasından bul
export function periyotMs(k) {
  const p = k.getPeriod?.(); const b = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[p?.type];
  return b ? b * (p.span || 1) : null;
}
// Zaman damgası varsa sıra her zaman ondan: KLineChart eski mumları başa ekleyince dataIndex'i güncellemiyor (Q17)
export function ix(k, p) {
  const L = k.getDataList();
  if (p?.timestamp == null || !L.length) return p?.dataIndex != null && Number.isFinite(p.dataIndex) ? p.dataIndex : 0;
  const t = p.timestamp, son = L.length - 1;
  if (t >= L[son].timestamp) { const adim = periyotMs(k) || (son > 0 ? L[son].timestamp - L[son - 1].timestamp : 6e4); return son + Math.round((t - L[son].timestamp) / adim); }  // (Q20)
  if (t <= L[0].timestamp) return 0;
  let lo = 0, hi = son; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (L[m].timestamp <= t) lo = m; else hi = m - 1; }
  return lo;
}
// Çapa yüklü geçmişten eskiyse hesap ilk yüklü mumdan yapılıp sessizce yanlış çıkıyordu: uyarı gösterilir (Q23)
const eskiMi = (k, ...noktalar) => { const L = k.getDataList(); return L.length > 0 && noktalar.some(p => p?.timestamp != null && p.timestamp < L[0].timestamp); };
const eskiUyari = () => [T(8, 22, "⚠ Çizimin başı yüklü geçmişten eski: hesap için grafiği sola kaydırıp geçmişi yükle", { renk: "#fff", bg: "rgba(242,54,69,0.85)", pad: 5, padY: 3, align: "left", baseline: "top" })];
const fmt = (k, v) => { const p = k.getSymbol()?.pricePrecision ?? 2; return trMetin(Number(v).toFixed(p)); };
const pikselY = (k, v) => k.convertToPixel({ value: v }, { paneId: "candle_pane" })?.y;
const pikselX = (k, i) => k.convertToPixel({ dataIndex: i }, { paneId: "candle_pane" })?.x;
const acikSeviyeler = a => (a.seviyeler || []).filter(s => s.acik).sort((x, y) => x.deger - y.deger);
const oranYaz = (a, d) => a.oranYuzde ? trMetin((d * 100).toFixed(1)) + "%" : trMetin(String(+d.toFixed(3)));

// Fibonacci düzeltme / uzatma için ortak seviye çizimi
function fibCiz({ c, a, k, b }, deger2y, baslangicX, bitisX, fiyatHesap) {
  const sev = acikSeviyeler(a), sekiller = [];
  // Çizgi, etiketindeki fiyattan piksele çevrilerek çizilir: log ölçekte piksel doğrusal değil (0,5 çizgisi 141'de, etiket 150, Q9)
  if (fiyatHesap) { const d2y = deger2y; deger2y = d => { const y = pikselY(k, fiyatHesap(d)); return Number.isFinite(y) ? y : d2y(d); }; }
  const solX = a.solUzat ? 0 : baslangicX, sagX = a.sagUzat ? b.width : bitisX;
  let onceki = null;
  for (const s of sev) {
    const y = deger2y(s.deger);
    if (a.arkaplan && onceki) sekiller.push(P([{ x: solX, y: onceki.y }, { x: sagX, y: onceki.y }, { x: sagX, y }, { x: solX, y }], hexRgba(s.renk, a.saydamlik), null, false));
    onceki = { y, s };
  }
  for (const s of sev) {
    const y = deger2y(s.deger);
    sekiller.push(L([{ x: solX, y }, { x: sagX, y }], cs(a, { renk: s.renk })));
    const parca = [];
    if (a.oranlar) parca.push(oranYaz(a, s.deger));
    if (a.fiyatlar) parca.push(`(${fmt(k, fiyatHesap(s.deger))})`);
    if (parca.length) sekiller.push(T(a.etiketSol ? solX + (a.solUzat ? 4 : -4) : sagX + 4, y + (a.etiketUst ? -2 : 2), parca.join(" "),
      { renk: s.renk, align: a.etiketSol && !a.solUzat ? "right" : "left", baseline: a.etiketUst ? "bottom" : "top", boyut: 11 }));
  }
  return sekiller;
}

// ---------- ARAÇLAR ----------
// alanlar: ayar penceresinde gösterilecekler. "cizgi" = renk+kalınlık+stil.
export const ARACLAR = [];
const ekle = t => { ARACLAR.push(t); return t; };

// === Çizgiler ===
ekle({ ad: "trend", etiket: "Trend çizgisi", grup: "cizgiler", alt: "Çizgiler", ikon: "╱", adim: 2, kisayol: "Alt+T",
  ayar: { ...CIZGI, ...UZATMA, ortaNokta: false, fiyatEtiketleri: false, istatistik: false, ...YAZI, yaziBoyut: 12 },
  alanlar: ["cizgi", "uzat", "ortaNokta", "fiyatEtiketleri", "istatistik", "yazi"],
  ciz({ c, a, k, o }) {
    if (c.length < 2) return [];
    const [p, q] = uzat(c[0], c[1], a.solUzat, a.sagUzat);
    const s = [L([p, q], cs(a))];
    if (a.ortaNokta) { const m = orta(c[0], c[1]); s.push(C(m.x, m.y, 3, a.renk, null, false)); }
    if (a.fiyatEtiketleri) o.points.forEach((pt, i) => s.push(T(c[i].x, c[i].y - 6, fmt(k, pt.value), { renk: "#fff", bg: a.renk, pad: 3, align: "center" })));
    if (a.istatistik) s.push(...istatistikEtiketi(c, a, k, o));
    if (a.yazi) { const m = orta(c[0], c[1]); s.push(T(m.x, m.y - 6, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, kalin: a.kalin, italik: a.italik, align: "center" })); }
    return s;
  } });
function istatistikEtiketi(c, a, k, o) {
  const [p0, p1] = o.points; if (!p1) return [];
  const fark = p1.value - p0.value, yuzde = p0.value ? fark / p0.value * 100 : 0;
  const cubuk = ix(k, p1) - ix(k, p0);
  const aci = Math.atan2(c[0].y - c[1].y, c[1].x - c[0].x) * 180 / Math.PI;
  const satirlar = [`${isaret(fark)}${fmt(k, Math.abs(fark))} (${isaret(yuzde)}${trMetin(Math.abs(yuzde).toFixed(2))}%)`, `${cubuk} çubuk, ${sure(p1.timestamp - p0.timestamp)}`, `${trMetin(aci.toFixed(1))}°`];
  const x = Math.max(c[0].x, c[1].x) + 8, y = c[1].y;
  return satirlar.map((t, i) => T(x, y + i * 16 - 16, t, { renk: "#fff", bg: hexRgba(a.renk, 0.85), pad: 4, padY: 2, baseline: "middle" }));
}
ekle({ ad: "isin", etiket: "Işın", grup: "cizgiler", alt: "Çizgiler", ikon: "↗", adim: 2,
  ayar: { ...CIZGI, ...YAZI, yaziBoyut: 12 }, alanlar: ["cizgi", "yazi"],
  ciz({ c, a }) { if (c.length < 2) return []; const [, q] = uzat(c[0], c[1], false, true); const s = [L([c[0], q], cs(a))]; if (a.yazi) s.push(T(c[1].x, c[1].y - 6, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut })); return s; } });
ekle({ ad: "bilgi", etiket: "Bilgi çizgisi", grup: "cizgiler", alt: "Çizgiler", ikon: "⟋ⁱ", adim: 2,
  ayar: { ...CIZGI, ...UZATMA }, alanlar: ["cizgi", "uzat"],
  ciz({ c, a, k, o }) { if (c.length < 2) return []; const [p, q] = uzat(c[0], c[1], a.solUzat, a.sagUzat); return [L([p, q], cs(a)), ...istatistikEtiketi(c, a, k, o)]; } });
ekle({ ad: "uzatilmis", etiket: "Uzatılmış çizgi", grup: "cizgiler", alt: "Çizgiler", ikon: "⟷", adim: 2,
  ayar: { ...CIZGI }, alanlar: ["cizgi"],
  ciz({ c, a }) { if (c.length < 2) return []; return [L(uzat(c[0], c[1], true, true), cs(a))]; } });
ekle({ ad: "trendAcisi", etiket: "Trend açısı", grup: "cizgiler", alt: "Çizgiler", ikon: "∠", adim: 2,
  ayar: { ...CIZGI, ...UZATMA }, alanlar: ["cizgi", "uzat"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const aci = Math.atan2(c[0].y - c[1].y, c[1].x - c[0].x), r = Math.min(60, uz(c[0], c[1]) * 0.6);
    const yay = []; const n = 24; for (let i = 0; i <= n; i++) { const t = -aci * i / n; yay.push({ x: c[0].x + r * Math.cos(t), y: c[0].y + r * Math.sin(t) }); }
    return [L(uzat(c[0], c[1], a.solUzat, a.sagUzat), cs(a)), L([c[0], { x: c[0].x + r + 20, y: c[0].y }], cs(a, { stil: "dashed", kalinlik: 1 }), false), L(yay, cs(a, { kalinlik: 1 }), false),
      T(c[0].x + r + 6, c[0].y + (aci > 0 ? -6 : 14), trMetin((aci * 180 / Math.PI).toFixed(2)) + "°", { renk: a.renk })];
  } });
ekle({ ad: "yatay", etiket: "Yatay çizgi", grup: "cizgiler", alt: "Çizgiler", ikon: "─", adim: 1, kisayol: "Alt+H",
  ayar: { ...CIZGI, kalinlik: 1, fiyatEtiketi: true, ...YAZI, yaziBoyut: 12, yaziKonum: "sag" }, alanlar: ["cizgi", "fiyatEtiketi", "yazi", "yaziKonum"],
  ciz({ c, a, b }) {
    if (!c.length) return [];
    const s = [L([{ x: 0, y: c[0].y }, { x: b.width, y: c[0].y }], cs(a))];
    if (a.yazi) s.push(T(a.yaziKonum === "sol" ? 6 : a.yaziKonum === "orta" ? b.width / 2 : b.width - 6, c[0].y - 3, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, kalin: a.kalin, italik: a.italik, align: a.yaziKonum === "sol" ? "left" : a.yaziKonum === "orta" ? "center" : "right" }));
    return s;
  },
  yEksen: true });
ekle({ ad: "yatayIsin", etiket: "Yatay ışın", grup: "cizgiler", alt: "Çizgiler", ikon: "⟶", adim: 1, kisayol: "Alt+J",
  ayar: { ...CIZGI, kalinlik: 1, fiyatEtiketi: true, ...YAZI, yaziBoyut: 12 }, alanlar: ["cizgi", "fiyatEtiketi", "yazi"],
  ciz({ c, a, b }) { if (!c.length) return []; const s = [L([c[0], { x: b.width, y: c[0].y }], cs(a))]; if (a.yazi) s.push(T(c[0].x + 6, c[0].y - 3, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut })); return s; },
  yEksen: true });
ekle({ ad: "dikey", etiket: "Dikey çizgi", grup: "cizgiler", alt: "Çizgiler", ikon: "│", adim: 1, kisayol: "Alt+V",
  ayar: { ...CIZGI, kalinlik: 1, zamanEtiketi: true }, alanlar: ["cizgi"],
  ciz({ c, a, b }) { if (!c.length) return []; return [L([{ x: c[0].x, y: 0 }, { x: c[0].x, y: b.height }], cs(a))]; }, xEksen: true });
ekle({ ad: "capraz", etiket: "Çapraz çizgi", grup: "cizgiler", alt: "Çizgiler", ikon: "┼", adim: 1, kisayol: "Alt+C",
  ayar: { ...CIZGI, kalinlik: 1 }, alanlar: ["cizgi"],
  ciz({ c, a, b }) { if (!c.length) return []; return [L([{ x: 0, y: c[0].y }, { x: b.width, y: c[0].y }], cs(a)), L([{ x: c[0].x, y: 0 }, { x: c[0].x, y: b.height }], cs(a))]; },
  yEksen: true, xEksen: true });

// === Kanallar ===
ekle({ ad: "paralelKanal", etiket: "Paralel kanal", grup: "cizgiler", alt: "Kanallar", ikon: "⫽", adim: 3,
  ayar: { ...CIZGI, ...UZATMA, ...DOLGU, ortaCizgi: true }, alanlar: ["cizgi", "uzat", "dolgu", "ortaCizgi"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const s = []; const [p, q] = uzat(c[0], c[1], a.solUzat, a.sagUzat); s.push(L([p, q], cs(a)));
    if (c.length < 3) return s;
    const dy = c[2].y - yOn(c[0], c[1], c[2].x);
    const p2 = { x: p.x, y: p.y + dy }, q2 = { x: q.x, y: q.y + dy };
    if (a.dolgu) s.unshift(P([p, q, q2, p2], a.dolguRenk, null, false));
    s.push(L([p2, q2], cs(a)));
    if (a.ortaCizgi) s.push(L([{ x: p.x, y: p.y + dy / 2 }, { x: q.x, y: q.y + dy / 2 }], cs(a, { stil: "dashed", kalinlik: 1 })));
    return s;
  } });
ekle({ ad: "regresyon", etiket: "Regresyon trendi", grup: "cizgiler", alt: "Kanallar", ikon: "⟋̳", adim: 2,
  ayar: { ...CIZGI, kalinlik: 1, sapma: 2, sagUzat: false, ...DOLGU, dolguRenk: "rgba(41,98,255,0.12)", kaynak: "close" }, alanlar: ["cizgi", "sapma", "sagUzat", "dolgu"],
  ciz({ c, a, k, o }) {
    if (c.length < 2) return [];
    if (eskiMi(k, o.points[0], o.points[1])) return [L([c[0], c[1]], cs(a)), ...eskiUyari()];
    const liste = k.getDataList(); let i0 = ix(k, o.points[0]), i1 = ix(k, o.points[1]);
    if (i0 > i1) [i0, i1] = [i1, i0];
    i0 = Math.max(0, i0); i1 = Math.min(liste.length - 1, i1);
    const n = i1 - i0 + 1; if (n < 2) return [L([c[0], c[1]], cs(a))];
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let i = i0; i <= i1; i++) { const x = i - i0, y = liste[i].close; sx += x; sy += y; sxy += x * y; sxx += x * x; }
    const egim = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), kes = (sy - egim * sx) / n;
    let kare = 0; for (let i = i0; i <= i1; i++) { const r = liste[i].close - (kes + egim * (i - i0)); kare += r * r; }
    const sd = Math.sqrt(kare / n) * a.sapma;
    const son = a.sagUzat ? i1 + 200 : i1;
    const nok = (i, kayma) => ({ x: pikselX(k, i), y: pikselY(k, kes + egim * (i - i0) + kayma) });
    const orta1 = [nok(i0, 0), nok(son, 0)], ust = [nok(i0, sd), nok(son, sd)], alt = [nok(i0, -sd), nok(son, -sd)];
    const s = [];
    if (a.dolgu) s.push(P([ust[0], ust[1], alt[1], alt[0]], a.dolguRenk, null, false));
    s.push(L(orta1, cs(a, { stil: "dashed" })), L(ust, cs(a)), L(alt, cs(a)));
    return s;
  } });
ekle({ ad: "duzUstAlt", etiket: "Düz üst/alt", grup: "cizgiler", alt: "Kanallar", ikon: "⫻", adim: 3,
  ayar: { ...CIZGI, ...UZATMA, ...DOLGU }, alanlar: ["cizgi", "uzat", "dolgu"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p, q] = uzat(c[0], c[1], a.solUzat, a.sagUzat); const s = [L([p, q], cs(a))];
    if (c.length < 3) return s;
    const y = c[2].y, p2 = { x: p.x, y }, q2 = { x: q.x, y };
    if (a.dolgu) s.unshift(P([p, q, q2, p2], a.dolguRenk, null, false));
    s.push(L([p2, q2], cs(a))); return s;
  } });
ekle({ ad: "ayrikKanal", etiket: "Ayrık kanal", grup: "cizgiler", alt: "Kanallar", ikon: "⋖", adim: 3,
  ayar: { ...CIZGI, ...UZATMA, ...DOLGU }, alanlar: ["cizgi", "uzat", "dolgu"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p, q] = uzat(c[0], c[1], a.solUzat, a.sagUzat); const s = [L([p, q], cs(a))];
    if (c.length < 3) return s;
    const p2 = { x: c[0].x, y: c[2].y }, q2 = { x: c[1].x, y: c[2].y - (c[1].y - c[0].y) };
    const [pp, qq] = uzat(p2, q2, a.solUzat, a.sagUzat);
    if (a.dolgu) s.unshift(P([c[0], c[1], q2, p2], a.dolguRenk, null, false));
    s.push(L([pp, qq], cs(a))); return s;
  } });

// === Çatallar ===
function catal(c, a, tip) {
  if (c.length < 2) return [];
  const s = [L([c[0], c[1]], cs(a, { kalinlik: 1 }))];
  if (c.length < 3) return s;
  let bas = c[0];
  if (tip === "schiff") bas = { x: c[0].x, y: (c[0].y + c[1].y) / 2 };
  if (tip === "schiffMod") bas = orta(c[0], c[1]);
  if (tip === "ic") bas = orta(c[0], orta(c[1], c[2]));
  const m = orta(c[1], c[2]);
  const dx = m.x - bas.x, dy = m.y - bas.y, n = Math.hypot(dx, dy) || 1, ux = dx / n * UZAK, uy = dy / n * UZAK;
  s.push(L([c[1], c[2]], cs(a, { kalinlik: 1 })));
  s.push(L([bas, { x: m.x + ux, y: m.y + uy }], cs(a, { renk: "#f23645" })));
  for (const sv of acikSeviyeler(a)) {
    for (const yon of [1, -1]) {
      const ox = (c[1].x - m.x) * sv.deger * yon, oy = (c[1].y - m.y) * sv.deger * yon;
      const b0 = { x: m.x + ox, y: m.y + oy };
      s.push(L([b0, { x: b0.x + ux, y: b0.y + uy }], cs(a, { renk: sv.renk })));
    }
  }
  return s;
}
for (const [ad, etiket, tip, ikon] of [["catal", "Çatal (Andrews)", "", "⋔"], ["schiffCatal", "Schiff çatalı", "schiff", "⋔ˢ"], ["schiffModCatal", "Değiştirilmiş Schiff çatalı", "schiffMod", "⋔ᵐ"], ["icCatal", "İç çatal", "ic", "⋔ⁱ"]])
  ekle({ ad, etiket, grup: "cizgiler", alt: "Çatallar", ikon, adim: 3, ayar: { ...CIZGI, kalinlik: 1, seviyeler: CATAL }, alanlar: ["cizgi", "seviyeler"], ciz: ({ c, a }) => catal(c, a, tip) });

// === Fibonacci ===
ekle({ ad: "fib", etiket: "Fib düzeltmesi", grup: "fib", alt: "Fibonacci", ikon: "𝐅", adim: 2, kisayol: "Alt+F",
  ayar: { ...FIB_AYAR }, alanlar: ["fibCizgi", "seviyeler", "fibSecenek", "uzat"],
  ciz(p) {
    const { c, a, o } = p; if (c.length < 2) return [];
    const [y0, y1] = a.ters ? [c[1].y, c[0].y] : [c[0].y, c[1].y];
    const [v0, v1] = a.ters ? [o.points[1].value, o.points[0].value] : [o.points[0].value, o.points[1].value];
    const s = [];
    if (a.trendGoster) s.push(L([c[0], c[1]], cs(a, { renk: a.trendRenk, stil: "dashed", kalinlik: 1 })));
    return s.concat(fibCiz(p, d => y1 + (y0 - y1) * d, Math.min(c[0].x, c[1].x), Math.max(c[0].x, c[1].x), d => v1 + (v0 - v1) * d));
  } });
ekle({ ad: "fibUzatma", etiket: "Trende dayalı Fib uzatması", grup: "fib", alt: "Fibonacci", ikon: "𝐅⁺", adim: 3,
  ayar: { ...FIB_AYAR, seviyeler: FIB_SEVIYE.map(s => ({ ...s, acik: [0, 0.618, 1, 1.618, 2.618].includes(s.deger) || s.acik && s.deger <= 1 })) },
  alanlar: ["fibCizgi", "seviyeler", "fibSecenek", "uzat"],
  ciz(p) {
    const { c, a, o } = p; if (c.length < 2) return [];
    const s = [L(c.slice(0, 3), cs(a, { renk: a.trendRenk, stil: "dashed", kalinlik: 1 }))];
    if (c.length < 3) return s;
    const yon = a.ters ? -1 : 1;  // "Ters çevir" seviyeleri öbür yöne açar (Q27)
    const dy = (c[1].y - c[0].y) * yon, dv = (o.points[1].value - o.points[0].value) * yon;
    const x0 = c[2].x, x1 = c[2].x + Math.max(80, Math.abs(c[1].x - c[0].x));
    return s.concat(fibCiz(p, d => c[2].y + dy * d, x0, x1, d => o.points[2].value + dv * d));
  } });
ekle({ ad: "fibKanal", etiket: "Fib kanalı", grup: "fib", alt: "Fibonacci", ikon: "𝐅⫽", adim: 3,
  ayar: { ...FIB_AYAR, seviyeler: FIB_SEVIYE.map(s => ({ ...s, acik: s.acik && s.deger <= 1 })), sagUzat: false }, alanlar: ["fibCizgi", "seviyeler", "uzat"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const s = [L(c.slice(0, 2), cs(a))]; if (c.length < 3) return s;
    const dy = c[2].y - yOn(c[0], c[1], c[2].x);
    let onceki = null;
    for (const sv of acikSeviyeler(a)) {
      const [p, q] = uzat({ x: c[0].x, y: c[0].y + dy * sv.deger }, { x: c[1].x, y: c[1].y + dy * sv.deger }, a.solUzat, a.sagUzat);
      if (a.arkaplan && onceki) s.push(P([onceki[0], onceki[1], q, p], hexRgba(sv.renk, a.saydamlik), null, false));
      s.push(L([p, q], cs(a, { renk: sv.renk })), T(p.x - 4, p.y, oranYaz(a, sv.deger), { renk: sv.renk, align: "right", baseline: "middle", boyut: 11 }));
      onceki = [p, q];
    }
    return s;
  } });
ekle({ ad: "fibZaman", etiket: "Fib zaman bölgesi", grup: "fib", alt: "Fibonacci", ikon: "𝐅|", adim: 2,
  ayar: { renk: "#2962ff", kalinlik: 1, stil: "solid", seviyeler: FIB_ZAMAN, oranlar: true }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a, b }) {
    if (c.length < 2) return [];
    const birim = c[1].x - c[0].x, s = [L([c[0], c[1]], cs(a, { stil: "dashed" }))];
    for (const sv of acikSeviyeler(a)) { const x = c[0].x + birim * sv.deger; s.push(L([{ x, y: 0 }, { x, y: b.height }], cs(a, { renk: sv.renk }), false), T(x + 3, b.height - 4, String(sv.deger), { renk: sv.renk, boyut: 11 })); }
    return s;
  } });
ekle({ ad: "fibTrendZaman", etiket: "Trende dayalı Fib zamanı", grup: "fib", alt: "Fibonacci", ikon: "𝐅⁝", adim: 3,
  ayar: { renk: "#2962ff", kalinlik: 1, stil: "solid", seviyeler: FIB_TREND_ZAMAN, oranlar: true }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a, b }) {
    if (c.length < 2) return [];
    const s = [L(c.slice(0, 3), cs(a, { stil: "dashed" }))]; if (c.length < 3) return s;
    const birim = c[1].x - c[0].x;
    for (const sv of acikSeviyeler(a)) { const x = c[2].x + birim * sv.deger; s.push(L([{ x, y: 0 }, { x, y: b.height }], cs(a, { renk: sv.renk }), false), T(x + 3, b.height - 4, String(sv.deger), { renk: sv.renk, boyut: 11 })); }
    return s;
  } });
ekle({ ad: "fibFan", etiket: "Fib hız direnci yelpazesi", grup: "fib", alt: "Fibonacci", ikon: "𝐅⟋", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: FIB_FAN, arkaplan: true, saydamlik: 0.1, oranlar: true, izgara: true }, alanlar: ["cizgi", "seviyeler", "izgara"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p0, p1] = c, dx = p1.x - p0.x, dy = p1.y - p0.y, s = [];
    if (a.izgara) for (const sv of acikSeviyeler(a)) {
      s.push(L([{ x: p0.x, y: p0.y + dy * sv.deger }, { x: p1.x, y: p0.y + dy * sv.deger }], cs(a, { renk: sv.renk, kalinlik: 1 }), false));
      s.push(L([{ x: p0.x + dx * sv.deger, y: p0.y }, { x: p0.x + dx * sv.deger, y: p1.y }], cs(a, { renk: sv.renk, kalinlik: 1 }), false));
    }
    let onceki = null;
    for (const sv of acikSeviyeler(a)) {
      const hedef = { x: p1.x, y: p0.y + dy * sv.deger }, [, q] = uzat(p0, hedef, false, true);
      if (a.arkaplan && onceki) s.push(P([p0, onceki, q], hexRgba(sv.renk, a.saydamlik), null, false));
      s.push(L([p0, q], cs(a, { renk: sv.renk })), T(p1.x + 4, hedef.y, oranYaz(a, sv.deger), { renk: sv.renk, baseline: "middle", boyut: 11 }));
      onceki = q;
    }
    return s;
  } });
ekle({ ad: "fibDaire", etiket: "Fib daireleri", grup: "fib", alt: "Fibonacci", ikon: "𝐅◯", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: FIB_DAIRE, oranlar: true, arkaplan: false, saydamlik: 0.08 }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const r = uz(c[0], c[1]), s = [L([c[0], c[1]], cs(a, { stil: "dashed" }))];
    for (const sv of acikSeviyeler(a).reverse()) { s.push(C(c[0].x, c[0].y, r * sv.deger, a.arkaplan ? hexRgba(sv.renk, a.saydamlik) : null, cs(a, { renk: sv.renk }))); if (a.oranlar) s.push(T(c[0].x + r * sv.deger + 3, c[0].y, String(sv.deger), { renk: sv.renk, baseline: "middle", boyut: 11 })); }
    return s;
  } });
ekle({ ad: "fibYay", etiket: "Fib hız direnci yayları", grup: "fib", alt: "Fibonacci", ikon: "𝐅⌒", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: FIB_DAIRE.map(s => ({ ...s, acik: s.deger <= 1 })), oranlar: true }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const r = uz(c[0], c[1]), s = [L([c[0], c[1]], cs(a, { stil: "dashed" }))], ust = c[1].y < c[0].y;
    for (const sv of acikSeviyeler(a)) {
      const nok = []; for (let i = 0; i <= 48; i++) { const t = Math.PI * i / 48; nok.push({ x: c[1].x + r * sv.deger * Math.cos(t), y: c[1].y + (ust ? 1 : -1) * r * sv.deger * Math.sin(t) }); }
      s.push(L(nok, cs(a, { renk: sv.renk })), T(c[1].x, c[1].y + (ust ? 1 : -1) * r * sv.deger, String(sv.deger), { renk: sv.renk, align: "center", baseline: ust ? "top" : "bottom", boyut: 11 }));
    }
    return s;
  } });
ekle({ ad: "fibKama", etiket: "Fib kaması", grup: "fib", alt: "Fibonacci", ikon: "𝐅◸", adim: 3,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: FIB_DAIRE.map(s => ({ ...s, acik: s.deger <= 1 })), arkaplan: true, saydamlik: 0.1 }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const s = [L([c[0], c[1]], cs(a))]; if (c.length < 3) return s;
    s.push(L([c[0], c[2]], cs(a)));
    const r = uz(c[0], c[1]), a1 = Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x), a2 = Math.atan2(c[2].y - c[0].y, c[2].x - c[0].x);
    let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    let onceki = null;
    for (const sv of acikSeviyeler(a)) {
      const nok = []; for (let i = 0; i <= 32; i++) { const t = a1 + d * i / 32; nok.push({ x: c[0].x + r * sv.deger * Math.cos(t), y: c[0].y + r * sv.deger * Math.sin(t) }); }
      if (a.arkaplan && onceki) s.push(P([...onceki, ...nok.slice().reverse()], hexRgba(sv.renk, a.saydamlik), null, false));
      s.push(L(nok, cs(a, { renk: sv.renk }))); onceki = nok;
    }
    return s;
  } });
ekle({ ad: "fibSpiral", etiket: "Fib sarmalı", grup: "fib", alt: "Fibonacci", ikon: "𝐅@", adim: 2,
  ayar: { renk: "#f23645", kalinlik: 1, stil: "solid", tur: 3 }, alanlar: ["cizgi"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const r0 = uz(c[0], c[1]) / 4, aci0 = Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x), b = Math.log(1.618034) / (Math.PI / 2), nok = [];
    for (let i = -400; i <= 400; i++) { const t = i / 40; const r = r0 * Math.exp(b * t); if (r > 6000) break; nok.push({ x: c[0].x + r * Math.cos(aci0 + t), y: c[0].y + r * Math.sin(aci0 + t) }); }
    return [L([c[0], c[1]], cs(a, { stil: "dashed" })), L(nok, cs(a))];
  } });

// === Gann ===
ekle({ ad: "gannKutu", etiket: "Gann kutusu", grup: "fib", alt: "Gann", ikon: "⊞", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: GANN_KUTU, arkaplan: true, saydamlik: 0.1, oranlar: true, acilar: false }, alanlar: ["cizgi", "seviyeler", "acilar"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p0, p1] = c, dx = p1.x - p0.x, dy = p1.y - p0.y, sev = acikSeviyeler(a), s = [];
    let onceki = null;
    for (const sv of sev) {
      const y = p0.y + dy * sv.deger, x = p0.x + dx * sv.deger;
      if (a.arkaplan && onceki != null) s.push(P([{ x: p0.x, y: onceki }, { x: p1.x, y: onceki }, { x: p1.x, y }, { x: p0.x, y }], hexRgba(sv.renk, a.saydamlik), null, false));
      s.push(L([{ x: p0.x, y }, { x: p1.x, y }], cs(a, { renk: sv.renk })), L([{ x, y: p0.y }, { x, y: p1.y }], cs(a, { renk: sv.renk })));
      if (a.oranlar) { s.push(T(p0.x - 4, y, String(sv.deger), { renk: sv.renk, align: "right", baseline: "middle", boyut: 10 }), T(x, Math.max(p0.y, p1.y) + 3, String(sv.deger), { renk: sv.renk, align: "center", baseline: "top", boyut: 10 })); }
      onceki = y;
    }
    if (a.acilar) s.push(L([p0, p1], cs(a, { stil: "dashed" })), L([{ x: p0.x, y: p1.y }, { x: p1.x, y: p0.y }], cs(a, { stil: "dashed" })));
    return s;
  } });
ekle({ ad: "gannFan", etiket: "Gann yelpazesi", grup: "fib", alt: "Gann", ikon: "⋰", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", seviyeler: GANN_FAN, arkaplan: true, saydamlik: 0.08, oranlar: true }, alanlar: ["cizgi", "seviyeler"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p0, p1] = c, dx = p1.x - p0.x, dy = p1.y - p0.y, s = [];
    const ad = r => (r >= 1 ? `${+r.toFixed(2)}x1` : `1x${+(1 / r).toFixed(2)}`);
    let onceki = null;
    for (const sv of [...acikSeviyeler(a)].reverse()) {
      const hedef = { x: p0.x + dx, y: p0.y + dy * sv.deger }, [, q] = uzat(p0, hedef, false, true);
      if (a.arkaplan && onceki) s.push(P([p0, onceki, q], hexRgba(sv.renk, a.saydamlik), null, false));
      s.push(L([p0, q], cs(a, { renk: sv.renk })), T(hedef.x + 4, hedef.y, ad(sv.deger), { renk: sv.renk, baseline: "middle", boyut: 10 }));
      onceki = q;
    }
    return s;
  } });
ekle({ ad: "gannKare", etiket: "Gann karesi", grup: "fib", alt: "Gann", ikon: "⊠", adim: 2,
  ayar: { renk: "#787b86", kalinlik: 1, stil: "solid", arkaplan: true, saydamlik: 0.06 }, alanlar: ["cizgi"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const [p0, p1] = c, s = [], dx = p1.x - p0.x, dy = p1.y - p0.y;
    for (let i = 0; i <= 4; i++) { s.push(L([{ x: p0.x, y: p0.y + dy * i / 4 }, { x: p1.x, y: p0.y + dy * i / 4 }], cs(a), false), L([{ x: p0.x + dx * i / 4, y: p0.y }, { x: p0.x + dx * i / 4, y: p1.y }], cs(a), false)); }
    s.push(L([p0, p1], cs(a, { renk: "#2962ff" })), L([{ x: p0.x, y: p1.y }, { x: p1.x, y: p0.y }], cs(a, { renk: "#2962ff" })));
    for (const [t, r] of [[0.5, "#ff9800"], [1, "#089981"]]) s.push(L([p0, { x: p1.x, y: p0.y + dy * t }], cs(a, { renk: r }), false), L([p0, { x: p0.x + dx * t, y: p1.y }], cs(a, { renk: r }), false));
    if (a.arkaplan) s.unshift(P([p0, { x: p1.x, y: p0.y }, p1, { x: p0.x, y: p1.y }], hexRgba("#2962ff", a.saydamlik), null, false));
    return s;
  } });

// === Formasyonlar ===
const DESEN = { renk: "#2962ff", kalinlik: 2, stil: "solid", dolgu: true, dolguRenk: "rgba(41,98,255,0.2)", yaziRenk: "#ffffff", yaziBoyut: 12, oranlar: true };
function etiket(c, harf, a, yukari) { return T(c.x, c.y + (yukari ? -8 : 8), harf, { renk: a.yaziRenk, bg: a.renk, pad: 4, padY: 2, align: "center", baseline: yukari ? "bottom" : "top", boyut: a.yaziBoyut }); }
const yukarida = (c, i) => { const o = c[i - 1], s = c[i + 1]; const k = o && s ? (o.y + s.y) / 2 : (o || s)?.y; return k == null || c[i].y < k; };
function oranEtiketi(a, b, deger, cz) { const m = orta(a, b); return [L([a, b], cs(cz, { stil: "dashed", kalinlik: 1 }), false), T(m.x, m.y, trMetin(deger.toFixed(3)), { renk: "#fff", bg: hexRgba(cz.renk, 0.8), pad: 3, padY: 1, align: "center", baseline: "middle", boyut: 11 })]; }
function harmonik(harfler, oranlar) {
  return ({ c, a, o }) => {
    const s = [], v = o.points.map(p => p.value);
    if (a.dolgu) { if (c.length >= 3) s.push(P(c.slice(0, 3), a.dolguRenk, null, false)); if (c.length >= 5) s.push(P(c.slice(2, 5), a.dolguRenk, null, false)); }
    if (c.length >= 2) s.push(L(c, cs(a)));
    if (a.oranlar) for (const [i, j, x, y, z, w] of oranlar) if (c.length > Math.max(i, j, x, y)) { const d = Math.abs(v[z] - v[w]) ? Math.abs(v[x] - v[y]) / Math.abs(v[z] - v[w]) : 0; s.push(...oranEtiketi(c[i], c[j], d, a)); }
    c.forEach((p, i) => harfler[i] && s.push(etiket(p, harfler[i], a, yukarida(c, i))));
    return s;
  };
}
ekle({ ad: "xabcd", etiket: "XABCD formasyonu", grup: "desen", alt: "Harmonik", ikon: "⋀⋁", adim: 5, ayar: { ...DESEN }, alanlar: ["cizgi", "dolgu", "desenYazi", "oranlar"],
  ciz: harmonik(["X", "A", "B", "C", "D"], [[0, 2, 1, 2, 0, 1], [1, 3, 2, 3, 1, 2], [2, 4, 3, 4, 2, 3], [0, 4, 1, 4, 0, 1]]) });
ekle({ ad: "cypher", etiket: "Cypher formasyonu", grup: "desen", alt: "Harmonik", ikon: "⋀ᶜ", adim: 5, ayar: { ...DESEN }, alanlar: ["cizgi", "dolgu", "desenYazi", "oranlar"],
  ciz: harmonik(["X", "A", "B", "C", "D"], [[0, 2, 1, 2, 0, 1], [0, 3, 0, 3, 0, 1], [1, 4, 3, 4, 0, 3]]) });
ekle({ ad: "abcd", etiket: "ABCD formasyonu", grup: "desen", alt: "Harmonik", ikon: "ᐱᐯ", adim: 4, ayar: { ...DESEN, dolgu: false }, alanlar: ["cizgi", "desenYazi", "oranlar"],
  ciz: harmonik(["A", "B", "C", "D"], [[0, 2, 1, 2, 0, 1], [1, 3, 2, 3, 1, 2]]) });
ekle({ ad: "ucgenDesen", etiket: "Üçgen formasyonu", grup: "desen", alt: "Harmonik", ikon: "◁", adim: 4, ayar: { ...DESEN }, alanlar: ["cizgi", "dolgu", "desenYazi"],
  ciz({ c, a }) {
    const s = [];
    if (a.dolgu && c.length >= 4) s.push(P([c[0], c[1], c[3], c[2]], a.dolguRenk, null, false));
    if (c.length >= 2) s.push(L(c, cs(a)));
    if (c.length >= 3) s.push(L([c[0], c[2]], cs(a, { stil: "dashed", kalinlik: 1 }), false));
    if (c.length >= 4) s.push(L([c[1], c[3]], cs(a, { stil: "dashed", kalinlik: 1 }), false));
    c.forEach((p, i) => s.push(etiket(p, "ABCD"[i], a, yukarida(c, i)))); return s;
  } });
ekle({ ad: "ucSurus", etiket: "Üç sürüş formasyonu", grup: "desen", alt: "Harmonik", ikon: "⩘", adim: 7, ayar: { ...DESEN, dolgu: false }, alanlar: ["cizgi", "desenYazi"],
  ciz({ c, a }) { const s = c.length >= 2 ? [L(c, cs(a))] : []; c.forEach((p, i) => { const h = ["", "1", "A", "2", "B", "3", ""][i]; if (h) s.push(etiket(p, h, a, yukarida(c, i))); }); return s; } });
ekle({ ad: "basOmuz", etiket: "Omuz baş omuz", grup: "desen", alt: "Grafik formasyonları", ikon: "⏜⏜⏜", adim: 7, ayar: { ...DESEN }, alanlar: ["cizgi", "dolgu", "desenYazi"],
  ciz({ c, a }) {
    const s = [];
    if (a.dolgu) for (const [i, j, k2] of [[0, 1, 2], [2, 3, 4], [4, 5, 6]]) if (c.length > k2) s.push(P([c[i], c[j], c[k2]], a.dolguRenk, null, false));
    if (c.length >= 2) s.push(L(c, cs(a)));
    if (c.length >= 5) s.push(L(uzat(c[2], c[4], true, true), cs(a, { stil: "dashed", kalinlik: 1 }), false));
    const ad = { 1: "Sol omuz", 3: "Baş", 5: "Sağ omuz" };
    c.forEach((p, i) => ad[i] && s.push(etiket(p, ad[i], a, yukarida(c, i))));
    return s;
  } });
for (const [ad, etiketY, harfler, ikon] of [
  ["elliottItki", "Elliott itki dalgası (12345)", ["0", "1", "2", "3", "4", "5"], "⑤"],
  ["elliottDuzeltme", "Elliott düzeltme dalgası (ABC)", ["0", "A", "B", "C"], "Ⓒ"],
  ["elliottUcgen", "Elliott üçgen dalgası (ABCDE)", ["0", "A", "B", "C", "D", "E"], "Ⓔ"],
  ["elliottIkili", "Elliott ikili kombinasyon (WXY)", ["0", "W", "X", "Y"], "Ⓨ"],
  ["elliottUclu", "Elliott üçlü kombinasyon (WXYXZ)", ["0", "W", "X", "Y", "X", "Z"], "Ⓩ"],
]) ekle({ ad, etiket: etiketY, grup: "desen", alt: "Elliott dalgaları", ikon, adim: harfler.length, ayar: { ...DESEN, renk: "#3179f5", dolgu: false, derece: "(1)" }, alanlar: ["cizgi", "desenYazi"],
  ciz({ c, a }) { const s = c.length >= 2 ? [L(c, cs(a))] : []; c.forEach((p, i) => s.push(T(p.x, p.y + (yukarida(c, i) ? -6 : 6), `(${harfler[i]})`, { renk: a.renk, align: "center", baseline: yukarida(c, i) ? "bottom" : "top", boyut: a.yaziBoyut + 1, kalin: true }))); return s; } });

// === Tahmin ve ölçüm ===
function pozisyon(uzun) {
  return {
    ad: uzun ? "uzunPozisyon" : "kisaPozisyon", etiket: uzun ? "Uzun pozisyon" : "Kısa pozisyon", grup: "tahmin", alt: "Tahmin ve ölçüm", ikon: uzun ? "⬆▭" : "⬇▭", adim: 1,
    ayar: { hesap: 1000, risk: 1, riskTip: "yuzde", hedefRenk: "rgba(8,153,129,0.25)", zararRenk: "rgba(242,54,69,0.25)", cizgiRenk: "#787b86", yaziBoyut: 12, ondalikMiktar: 4, etiketler: true, ...UZATMA },
    alanlar: ["pozisyon", "uzat"],
    // Tek tıkla oluşur; hedef ve zarar durdur noktaları otomatik eklenir
    tamamla(k, pts) {
      const r = k.getVisibleRange(), liste = k.getDataList();
      let yuk = -Infinity, dus = Infinity; for (let i = r.from; i < r.to && i < liste.length; i++) { yuk = Math.max(yuk, liste[i].high); dus = Math.min(dus, liste[i].low); }
      const aralik = isFinite(yuk) ? yuk - dus : pts[0].value * 0.02, g = pts[0].value, yon = uzun ? 1 : -1;
      const adim = periyotMs(k) || (liste.length > 1 ? liste.at(-1).timestamp - liste.at(-2).timestamp : 6e4);  // (Q20)
      const t1 = pts[0].timestamp + adim * 25;
      return [pts[0], { timestamp: t1, value: g + yon * aralik * 0.12 }, { timestamp: t1, value: g - yon * aralik * 0.06 }];
    },
    // Sağ kenar ortası: yalnızca genişlik (hedef ve zarar durdur fiyatı değişmez)
    tutamaclar({ c, a }) { if (c.length < 3 || a.sagUzat) return []; return [{ x: c[1].x, y: c[0].y, xi: [1, 2], yi: [] }]; },
    hareket({ points, performPointIndex }) { if (points.length >= 3) { if (performPointIndex === 2) points[1].timestamp = points[2].timestamp; else points[2].timestamp = points[1].timestamp; } },
    ciz({ c, a, k, o, b }) {
      if (c.length < 3) return [];
      const [g, h, z] = c, [pg, ph, pz] = o.points.map(p => p.value);
      let x0 = Math.min(g.x, h.x), x1 = Math.max(g.x, h.x);
      if (a.solUzat) x0 = Math.min(x0, 0); if (a.sagUzat) x1 = Math.max(x1, b.width); // grafiğin kenarına kadar
      const kar = ph - pg, zarar = pz - pg, oran = zarar ? Math.abs(kar / zarar) : 0;
      const riskTutar = a.riskTip === "yuzde" ? a.hesap * a.risk / 100 : a.risk;
      const miktar = Math.abs(zarar) ? riskTutar / Math.abs(zarar) : 0;
      const yuz = v => trMetin(pg ? (v / pg * 100).toFixed(2) : "0");
      const s = [
        P([{ x: x0, y: g.y }, { x: x1, y: g.y }, { x: x1, y: h.y }, { x: x0, y: h.y }], a.hedefRenk),
        P([{ x: x0, y: g.y }, { x: x1, y: g.y }, { x: x1, y: z.y }, { x: x0, y: z.y }], a.zararRenk),
        L([{ x: x0, y: g.y }, { x: x1, y: g.y }], { style: "solid", size: 1, color: a.cizgiRenk }),
      ];
      // Girişten sonraki mumlarda hedef ya da zarar durdura ilk değilen yerde işlem kapanır, alan orada donar
      // (TradingView'daki gibi). Önceden zarara değip sonra hedefe çıkan fiyat yeşil görünüyordu (Q25)
      const liste = k.getDataList(), son = liste.at(-1);
      if (son && o.points[0].timestamp <= son.timestamp) {
        const i0 = Math.max(0, ix(k, o.points[0])), iSon = Math.min(liste.length - 1, ix(k, o.points[1]));
        let bitis = null;
        for (let i = i0 + 1; i <= liste.length - 1 && (a.sagUzat || i <= iSon); i++) {
          const m = liste[i], zararda = uzun ? m.low <= pz : m.high >= pz, hedefte = uzun ? m.high >= ph : m.low <= ph;
          if (zararda) { bitis = { i, fiyat: pz }; break; }  // aynı mumda ikisi de: kötümser, önce zarar
          if (hedefte) { bitis = { i, fiyat: ph }; break; }
        }
        const fiyat = bitis ? bitis.fiyat : son.close, iBit = bitis ? bitis.i : liste.length - 1;
        const y = Math.max(Math.min(pikselY(k, fiyat), Math.max(h.y, z.y)), Math.min(h.y, z.y)), xs = Math.min(x1, pikselX(k, iBit) ?? x1);
        if (xs > x0) s.push(P([{ x: x0, y: g.y }, { x: xs, y: g.y }, { x: xs, y }, { x: x0, y }], (fiyat - pg) * (uzun ? 1 : -1) >= 0 ? "rgba(8,153,129,0.25)" : "rgba(242,54,69,0.25)", null, false));
      }
      if (a.etiketler) {
        const ort = (Math.max(x0, 0) + Math.min(x1, b.width)) / 2; // uzatılınca etiketler görünen bölümün ortasında
        const yukari = h.y < z.y;
        s.push(T(ort, h.y + (yukari ? -4 : 4), `Hedef: ${fmt(k, ph)} (${yuz(Math.abs(kar))}%) ${fmt(k, Math.abs(kar))}, Tutar: ${trMetin((miktar * Math.abs(kar)).toFixed(2))}`, { renk: "#fff", bg: "#089981", pad: 4, padY: 2, align: "center", baseline: yukari ? "bottom" : "top", boyut: a.yaziBoyut }));
        s.push(T(ort, z.y + (yukari ? 4 : -4), `Zarar durdur: ${fmt(k, pz)} (${yuz(Math.abs(zarar))}%) ${fmt(k, Math.abs(zarar))}, Tutar: ${trMetin(riskTutar.toFixed(2))}`, { renk: "#fff", bg: "#f23645", pad: 4, padY: 2, align: "center", baseline: yukari ? "top" : "bottom", boyut: a.yaziBoyut }));
        s.push(T(ort, g.y, `Risk/Ödül oranı: ${trMetin(oran.toFixed(2))}   Miktar: ${trMetin(miktar.toFixed(a.ondalikMiktar))}`, { renk: "#fff", bg: hexRgba("#787b86", 0.9), pad: 4, padY: 2, align: "center", baseline: "middle", boyut: a.yaziBoyut }));
      }
      return s;
    },
  };
}
ekle(pozisyon(true)); ekle(pozisyon(false));
ekle({ ad: "tahmin", etiket: "Tahmin", grup: "tahmin", alt: "Tahmin ve ölçüm", ikon: "⤳", adim: 2, ayar: { renk: "#2962ff", kalinlik: 2, stil: "solid", yaziBoyut: 12 }, alanlar: ["cizgi"],
  ciz({ c, a, k, o }) {
    if (c.length < 2) return [];
    const [p0, p1] = o.points, fark = p1.value - p0.value, yuz = p0.value ? fark / p0.value * 100 : 0, renk = fark >= 0 ? "#089981" : "#f23645";
    return [L([c[0], c[1]], cs(a)), C(c[0].x, c[0].y, 4, a.renk, null, false), C(c[1].x, c[1].y, 4, renk, null, false),
      T(c[1].x, c[1].y + (fark >= 0 ? -10 : 10), `${isaret(fark)}${fmt(k, Math.abs(fark))} (${isaret(yuz)}${trMetin(Math.abs(yuz).toFixed(2))}%)`, { renk: "#fff", bg: renk, pad: 4, padY: 2, align: "center", baseline: fark >= 0 ? "bottom" : "top", boyut: a.yaziBoyut }),
      T(c[1].x, c[1].y + (fark >= 0 ? -32 : 32), `${sure(p1.timestamp - p0.timestamp)}`, { renk: "#fff", bg: renk, pad: 4, padY: 2, align: "center", baseline: fark >= 0 ? "bottom" : "top", boyut: a.yaziBoyut })];
  } });
function olcum(tip) {
  return ({ c, a, k, o }) => {
    if (c.length < 2) return [];
    const [p0, p1] = o.points, fark = p1.value - p0.value, yuz = p0.value ? fark / p0.value * 100 : 0;
    const cubuk = ix(k, p1) - ix(k, p0);
    const yukari = fark >= 0, renk = tip === "tarih" ? a.renk : yukari ? "#2962ff" : "#f23645";
    const x0 = Math.min(c[0].x, c[1].x), x1 = Math.max(c[0].x, c[1].x), y0 = Math.min(c[0].y, c[1].y), y1 = Math.max(c[0].y, c[1].y);
    const s = [P([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], hexRgba(renk, 0.2))];
    const st = { style: "solid", size: 1, color: renk };
    if (tip !== "tarih") { const xm = (x0 + x1) / 2; s.push(L([{ x: xm, y: c[0].y }, { x: xm, y: c[1].y }], st, false), P(okBasi({ x: xm, y: c[0].y }, { x: xm, y: c[1].y }, 8), renk, null, false)); }
    if (tip !== "fiyat") { const ym = (y0 + y1) / 2; s.push(L([{ x: c[0].x, y: ym }, { x: c[1].x, y: ym }], st, false), P(okBasi({ x: c[0].x, y: ym }, { x: c[1].x, y: ym }, 8), renk, null, false)); }
    const satirlar = [];
    if (tip !== "tarih") satirlar.push(`${isaret(fark)}${fmt(k, Math.abs(fark))} (${isaret(yuz)}${trMetin(Math.abs(yuz).toFixed(2))}%)`);
    if (tip !== "fiyat") {
      let hacim = 0; const liste = k.getDataList(); const [i0, i1] = [ix(k, p0), ix(k, p1)].sort((x, y) => x - y);
      for (let i = Math.max(0, i0); i <= Math.min(liste.length - 1, i1); i++) hacim += liste[i].volume || 0;
      satirlar.push(`${cubuk} çubuk, ${sure(p1.timestamp - p0.timestamp)}`, `Hacim${eskiMi(k, p0, p1) ? " (eksik: geçmiş yüklü değil)" : ""} ${hacim >= 1e6 ? trMetin((hacim / 1e6).toFixed(2)) + "M" : hacim >= 1e3 ? trMetin((hacim / 1e3).toFixed(2)) + "K" : hacim.toFixed(0)}`);
    }
    const ustte = tip === "tarih" ? true : !yukari;
    const yb = ustte ? y1 + 8 : y0 - 8;
    satirlar.forEach((t, i) => s.push(T((x0 + x1) / 2, ustte ? yb + i * 17 : yb - (satirlar.length - 1 - i) * 17, t, { renk: "#fff", bg: hexRgba(renk, 0.9), pad: 5, padY: 2, align: "center", baseline: ustte ? "top" : "bottom" })));
    return s;
  };
}
ekle({ ad: "fiyatAraligi", etiket: "Fiyat aralığı", grup: "tahmin", alt: "Tahmin ve ölçüm", ikon: "⇳", adim: 2, ayar: { renk: "#2962ff" }, alanlar: ["renk"], ciz: olcum("fiyat") });
ekle({ ad: "tarihAraligi", etiket: "Tarih aralığı", grup: "tahmin", alt: "Tahmin ve ölçüm", ikon: "⇔", adim: 2, ayar: { renk: "#2962ff" }, alanlar: ["renk"], ciz: olcum("tarih") });
ekle({ ad: "tarihFiyatAraligi", etiket: "Tarih ve fiyat aralığı", grup: "tahmin", alt: "Tahmin ve ölçüm", ikon: "⤡", adim: 2, ayar: { renk: "#2962ff" }, alanlar: ["renk"], ciz: olcum("ikisi") });
ekle({ ad: "hacimProfili", etiket: "Sabit aralıklı hacim profili", grup: "tahmin", alt: "Hacim tabanlı", ikon: "▤", adim: 2,
  ayar: { satir: 24, genislik: 30, degerAlani: 70, yukariRenk: "rgba(41,98,255,0.35)", asagiRenk: "rgba(251,192,45,0.35)", yukariDARenk: "rgba(41,98,255,0.75)", asagiDARenk: "rgba(251,192,45,0.75)", pocRenk: "#f23645", kutu: true },
  alanlar: ["hacimProfili"],
  ciz({ c, a, k, o }) {
    if (c.length < 2) return [];
    if (eskiMi(k, o.points[0], o.points[1])) return eskiUyari();
    const liste = k.getDataList(); let [i0, i1] = [ix(k, o.points[0]), ix(k, o.points[1])].sort((x, y) => x - y);
    i0 = Math.max(0, i0); i1 = Math.min(liste.length - 1, i1); if (i1 < i0) return [];
    let yuk = -Infinity, dus = Infinity; for (let i = i0; i <= i1; i++) { yuk = Math.max(yuk, liste[i].high); dus = Math.min(dus, liste[i].low); }
    const n = Math.max(4, Math.min(200, a.satir | 0)), boy = (yuk - dus) / n || 1, yuk2 = Array(n).fill(0), asa = Array(n).fill(0);
    for (let i = i0; i <= i1; i++) {
      const m = liste[i], v = m.volume || 0, aralik = m.high - m.low || boy;
      for (let j = 0; j < n; j++) {
        const lo = dus + j * boy, hi = lo + boy, ortak = Math.max(0, Math.min(hi, m.high) - Math.max(lo, m.low)) || (m.high === m.low && m.close >= lo && m.close <= hi ? aralik : 0);
        const pay = v * ortak / aralik; if (m.close >= m.open) yuk2[j] += pay; else asa[j] += pay;
      }
    }
    const top = yuk2.map((v, j) => v + asa[j]), enb = Math.max(...top) || 1, poc = top.indexOf(enb);
    // Değer alanı: POC'dan başlayıp toplam hacmin %70'ine kadar genişle
    const hedef = top.reduce((x, y) => x + y, 0) * a.degerAlani / 100; let alt = poc, ust = poc, top2 = top[poc];
    while (top2 < hedef && (alt > 0 || ust < n - 1)) { const sa = alt > 0 ? top[alt - 1] : -1, su = ust < n - 1 ? top[ust + 1] : -1; if (su >= sa) top2 += top[++ust]; else top2 += top[--alt]; }
    const x0 = pikselX(k, i0), x1 = pikselX(k, i1), gen = (x1 - x0) * a.genislik / 100, s = [];
    if (a.kutu) s.push(P([{ x: x0, y: pikselY(k, yuk) }, { x: x1, y: pikselY(k, yuk) }, { x: x1, y: pikselY(k, dus) }, { x: x0, y: pikselY(k, dus) }], "rgba(41,98,255,0.04)", { color: "rgba(41,98,255,0.3)", size: 1 }));
    for (let j = 0; j < n; j++) {
      const ya = pikselY(k, dus + j * boy), yb = pikselY(k, dus + (j + 1) * boy) + 1, da = j >= alt && j <= ust;
      const wu = gen * yuk2[j] / enb, wd = gen * asa[j] / enb;
      if (wu > 0.5) s.push(P([{ x: x0, y: ya }, { x: x0 + wu, y: ya }, { x: x0 + wu, y: yb }, { x: x0, y: yb }], da ? a.yukariDARenk : a.yukariRenk, null, false));
      if (wd > 0.5) s.push(P([{ x: x0 + wu, y: ya }, { x: x0 + wu + wd, y: ya }, { x: x0 + wu + wd, y: yb }, { x: x0 + wu, y: yb }], da ? a.asagiDARenk : a.asagiRenk, null, false));
    }
    const yp = pikselY(k, dus + (poc + 0.5) * boy);
    s.push(L([{ x: x0, y: yp }, { x: x1, y: yp }], { style: "solid", size: 2, color: a.pocRenk }));
    return s;
  } });
ekle({ ad: "capaliVwap", etiket: "Çapalı VWAP", grup: "tahmin", alt: "Hacim tabanlı", ikon: "⚓", adim: 1,
  ayar: { renk: "#2962ff", kalinlik: 2, stil: "solid", bantlar: true, bantCarpan: 1, bantRenk: "#4caf50" }, alanlar: ["cizgi", "bantlar"],
  ciz({ a, k, o }) {
    if (eskiMi(k, o.points[0])) return eskiUyari();
    const liste = k.getDataList(), i0 = Math.max(0, ix(k, o.points[0])); if (i0 >= liste.length) return [];
    let pv = 0, v = 0, pv2 = 0; const orta1 = [], ust = [], alt = [];
    const r = k.getVisibleRange(), bas = i0;
    for (let i = bas; i < liste.length; i++) {
      const m = liste[i], tp = (m.high + m.low + m.close) / 3, h = m.volume || 1;
      pv += tp * h; v += h; pv2 += tp * tp * h;
      if (i < r.from - 2 || i > r.to + 2) continue;
      const vw = pv / v, sd = Math.sqrt(Math.max(0, pv2 / v - vw * vw)) * a.bantCarpan, x = pikselX(k, i);
      orta1.push({ x, y: pikselY(k, vw) }); if (a.bantlar) { ust.push({ x, y: pikselY(k, vw + sd) }); alt.push({ x, y: pikselY(k, vw - sd) }); }
    }
    const s = [];
    if (a.bantlar && ust.length > 1) { s.push(P([...ust, ...alt.slice().reverse()], hexRgba(a.bantRenk, 0.08), null, false), L(ust, cs(a, { renk: a.bantRenk, kalinlik: 1 }), false), L(alt, cs(a, { renk: a.bantRenk, kalinlik: 1 }), false)); }
    if (orta1.length > 1) s.push(L(orta1, cs(a)));
    return s;
  } });

// === Şekiller ===
const SEKIL = { renk: "#9c27b0", kalinlik: 2, stil: "solid", dolgu: true, dolguRenk: "rgba(156,39,176,0.2)", ...YAZI, yaziBoyut: 14 };
const sekilYazi = (a, x, y) => (a.yazi ? [T(x, y, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, kalin: a.kalin, italik: a.italik, align: "center", baseline: "middle" })] : []);
ekle({ ad: "dikdortgen", etiket: "Dikdörtgen", grup: "sekil", alt: "Şekiller", ikon: "▭", adim: 2, kisayol: "Alt+Shift+R", ayar: { ...SEKIL, ...UZATMA, ortaCizgi: false }, alanlar: ["cizgi", "dolgu", "uzat", "ortaCizgi", "yazi"],
  ciz({ c, a, b }) {
    if (c.length < 2) return [];
    let x0 = Math.min(c[0].x, c[1].x), x1 = Math.max(c[0].x, c[1].x); const y0 = Math.min(c[0].y, c[1].y), y1 = Math.max(c[0].y, c[1].y);
    if (a.solUzat) x0 = 0; if (a.sagUzat) x1 = b.width;
    const s = [P([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], a.dolgu ? a.dolguRenk : SAYDAM, cs(a))];
    if (a.ortaCizgi) s.push(L([{ x: x0, y: (y0 + y1) / 2 }, { x: x1, y: (y0 + y1) / 2 }], cs(a, { stil: "dashed", kalinlik: 1 }), false));
    return s.concat(sekilYazi(a, (x0 + x1) / 2, (y0 + y1) / 2));
  },
  // Diğer iki köşe ve dört kenarın ortası (TradingView gibi): kenar tutamacı yalnızca o kenarı oynatır
  tutamaclar({ c, a }) {
    if (c.length < 2) return [];
    const sag = c[1].x >= c[0].x ? 1 : 0, sol = 1 - sag, ust = c[1].y <= c[0].y ? 1 : 0, alt = 1 - ust;
    const xm = (c[0].x + c[1].x) / 2, ym = (c[0].y + c[1].y) / 2, t = [];
    if (!a.sagUzat) t.push({ x: c[sag].x, y: ym, xi: [sag], yi: [] });
    if (!a.solUzat) t.push({ x: c[sol].x, y: ym, xi: [sol], yi: [] });
    t.push({ x: xm, y: c[ust].y, xi: [], yi: [ust] }, { x: xm, y: c[alt].y, xi: [], yi: [alt] });
    t.push({ x: c[1].x, y: c[0].y, xi: [1], yi: [0] }, { x: c[0].x, y: c[1].y, xi: [0], yi: [1] });
    return t;
  } });
ekle({ ad: "donukDikdortgen", etiket: "Döndürülmüş dikdörtgen", grup: "sekil", alt: "Şekiller", ikon: "◇", adim: 3, ayar: { ...SEKIL }, alanlar: ["cizgi", "dolgu", "yazi"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    if (c.length < 3) return [L(c, cs(a))];
    const dx = c[1].x - c[0].x, dy = c[1].y - c[0].y, n = Math.hypot(dx, dy) || 1, nx = -dy / n, ny = dx / n;
    const d = (c[2].x - c[0].x) * nx + (c[2].y - c[0].y) * ny;
    const k4 = [c[0], c[1], { x: c[1].x + nx * d, y: c[1].y + ny * d }, { x: c[0].x + nx * d, y: c[0].y + ny * d }];
    const m = orta(k4[0], k4[2]);
    return [P(k4, a.dolgu ? a.dolguRenk : SAYDAM, cs(a)), ...sekilYazi(a, m.x, m.y)];
  } });
ekle({ ad: "daire", etiket: "Daire", grup: "sekil", alt: "Şekiller", ikon: "◯", adim: 2, ayar: { ...SEKIL }, alanlar: ["cizgi", "dolgu", "yazi"],
  ciz({ c, a }) { if (c.length < 2) return []; return [C(c[0].x, c[0].y, uz(c[0], c[1]), a.dolgu ? a.dolguRenk : null, cs(a)), ...sekilYazi(a, c[0].x, c[0].y)]; } });
ekle({ ad: "elips", etiket: "Elips", grup: "sekil", alt: "Şekiller", ikon: "⬭", adim: 2, ayar: { ...SEKIL }, alanlar: ["cizgi", "dolgu", "yazi"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    const m = orta(c[0], c[1]), rx = Math.abs(c[1].x - c[0].x) / 2, ry = Math.abs(c[1].y - c[0].y) / 2, nok = [];
    for (let i = 0; i < 72; i++) { const t = i / 72 * Math.PI * 2; nok.push({ x: m.x + rx * Math.cos(t), y: m.y + ry * Math.sin(t) }); }
    return [P(nok, a.dolgu ? a.dolguRenk : SAYDAM, cs(a)), ...sekilYazi(a, m.x, m.y)];
  } });
ekle({ ad: "ucgen", etiket: "Üçgen", grup: "sekil", alt: "Şekiller", ikon: "△", adim: 3, ayar: { ...SEKIL }, alanlar: ["cizgi", "dolgu", "yazi"],
  ciz({ c, a }) { if (c.length < 2) return []; if (c.length < 3) return [L(c, cs(a))]; const m = { x: (c[0].x + c[1].x + c[2].x) / 3, y: (c[0].y + c[1].y + c[2].y) / 3 }; return [P(c, a.dolgu ? a.dolguRenk : SAYDAM, cs(a)), ...sekilYazi(a, m.x, m.y)]; } });
ekle({ ad: "yay", etiket: "Yay", grup: "sekil", alt: "Şekiller", ikon: "◠", adim: 3, ayar: { ...SEKIL }, alanlar: ["cizgi", "dolgu"],
  ciz({ c, a }) {
    if (c.length < 2) return [];
    if (c.length < 3) return [L(c, cs(a))];
    const k3 = ucNoktadanCember(c[0], c[1], c[2]); if (!k3) return [L(c, cs(a))];
    let a0 = Math.atan2(c[0].y - k3.y, c[0].x - k3.x), a1 = Math.atan2(c[1].y - k3.y, c[1].x - k3.x), a2 = Math.atan2(c[2].y - k3.y, c[2].x - k3.x);
    const norm = x => (x + 4 * Math.PI) % (2 * Math.PI);
    let d = norm(a1 - a0); if (norm(a2 - a0) > d) d = d - 2 * Math.PI;
    const nok = []; for (let i = 0; i <= 60; i++) { const t = a0 + d * i / 60; nok.push({ x: k3.x + k3.r * Math.cos(t), y: k3.y + k3.r * Math.sin(t) }); }
    return a.dolgu ? [P(nok, a.dolguRenk, cs(a))] : [L(nok, cs(a))];
  } });
ekle({ ad: "egri", etiket: "Eğri", grup: "sekil", alt: "Şekiller", ikon: "∿", adim: 3, ayar: { ...SEKIL, dolgu: false }, alanlar: ["cizgi"],
  ciz({ c, a }) { if (c.length < 2) return []; if (c.length < 3) return [L(c, cs(a))]; return [L(bezier([c[0], c[2], c[1]]), cs(a))]; } });
ekle({ ad: "ciftEgri", etiket: "Çift eğri", grup: "sekil", alt: "Şekiller", ikon: "∾", adim: 4, ayar: { ...SEKIL, dolgu: false }, alanlar: ["cizgi"],
  ciz({ c, a }) { if (c.length < 2) return []; if (c.length < 4) return [L(c, cs(a))]; return [L(bezier([c[0], c[2], c[3], c[1]], 60), cs(a))]; } });
ekle({ ad: "cokluCizgi", etiket: "Çoklu çizgi", grup: "sekil", alt: "Şekiller", ikon: "⌇", adim: 60, cokNoktali: true, ayar: { ...SEKIL, dolgu: false, kapali: false }, alanlar: ["cizgi", "dolgu", "kapali"],
  ciz({ c, a }) { if (c.length < 2) return []; const nok = a.kapali ? [...c, c[0]] : c; return a.dolgu || a.kapali ? [P(c, a.dolgu ? a.dolguRenk : SAYDAM, cs(a))] : [L(nok, cs(a))]; } });
ekle({ ad: "yol", etiket: "Yol (oklu)", grup: "sekil", alt: "Şekiller", ikon: "↝", adim: 60, cokNoktali: true, ayar: { ...CIZGI }, alanlar: ["cizgi"],
  ciz({ c, a }) { if (c.length < 2) return []; return [L(c, cs(a)), P(okBasi(c.at(-2), c.at(-1), 8 + a.kalinlik * 2), a.renk, null, false)]; } });
ekle({ ad: "firca", etiket: "Fırça", grup: "firca", alt: "Fırçalar", ikon: "🖌", adim: 2, surekli: true, ayar: { renk: "#2962ff", kalinlik: 2, stil: "solid" }, alanlar: ["cizgi"],
  ciz({ c, a }) { if (c.length < 2) return []; return [L(c, { ...cs(a), lineCap: "round", lineJoin: "round" })]; } });
ekle({ ad: "vurgulayici", etiket: "Vurgulayıcı", grup: "firca", alt: "Fırçalar", ikon: "🖍", adim: 2, surekli: true, ayar: { renk: "rgba(255,235,59,0.35)", kalinlik: 16, stil: "solid" }, alanlar: ["renk", "kalinlikBuyuk"],
  ciz({ c, a }) { if (c.length < 2) return []; return [L(c, { ...cs(a), lineCap: "round", lineJoin: "round" })]; } });

// === Yazı ve işaretler ===
const METIN = { ...YAZI, yazi: "Metin", yaziRenk: "#2962ff", arkaplan: false, arkaplanRenk: "rgba(41,98,255,0.2)", kenarlik: false, kenarRenk: "#2962ff" };
const metinSekli = (x, y, a, ek = {}) => T(x, y, a.yazi || " ", { renk: a.yaziRenk, boyut: a.yaziBoyut, kalin: a.kalin, italik: a.italik, bg: a.arkaplan ? a.arkaplanRenk : null, kenar: a.kenarlik ? a.kenarRenk : null, pad: a.arkaplan || a.kenarlik ? 6 : 0, olay: true, ...ek });
ekle({ ad: "metin", etiket: "Metin", grup: "yazi", alt: "Yazı ve notlar", ikon: "T", adim: 1, yaziIste: true, ayar: { ...METIN }, alanlar: ["metin"],
  ciz({ c, a }) { if (!c.length) return []; return (a.yazi || "").split("\n").map((satir, i) => metinSekli(c[0].x, c[0].y + i * (a.yaziBoyut + 4), { ...a, yazi: satir }, { baseline: "top" })); } });
ekle({ ad: "sabitMetin", etiket: "Sabitlenmiş metin", grup: "yazi", alt: "Yazı ve notlar", ikon: "Ŧ", adim: 1, yaziIste: true, ayar: { ...METIN, arkaplan: true }, alanlar: ["metin"],
  ciz({ c, a }) { if (!c.length) return []; return [C(c[0].x, c[0].y, 3, a.yaziRenk, null, false), metinSekli(c[0].x + 6, c[0].y - 6, a)]; } });
ekle({ ad: "not", etiket: "Not", grup: "yazi", alt: "Yazı ve notlar", ikon: "📝", adim: 1, yaziIste: true, ayar: { ...METIN, yazi: "Not", arkaplan: true, arkaplanRenk: "rgba(30,34,45,0.95)", kenarlik: true, kenarRenk: "#f7a600", yaziRenk: "#d1d4dc", yaziBoyut: 13, isaretRenk: "#f7a600" }, alanlar: ["metin"],
  ciz({ c, a }) {
    if (!c.length) return [];
    const s = [P([{ x: c[0].x - 9, y: c[0].y - 22 }, { x: c[0].x + 9, y: c[0].y - 22 }, { x: c[0].x + 9, y: c[0].y - 6 }, { x: c[0].x, y: c[0].y }, { x: c[0].x - 9, y: c[0].y - 6 }], a.isaretRenk)];
    (a.yazi || "").split("\n").forEach((satir, i) => s.push(metinSekli(c[0].x + 14, c[0].y - 22 + i * (a.yaziBoyut + 10), { ...a, yazi: satir }, { baseline: "top" })));
    return s;
  } });
ekle({ ad: "fiyatEtiketi", etiket: "Fiyat etiketi", grup: "yazi", alt: "Yazı ve notlar", ikon: "🏷", adim: 1, ayar: { renk: "#2962ff", yaziRenk: "#ffffff", yaziBoyut: 12 }, alanlar: ["renk", "metinRenk"],
  ciz({ c, a, k, o }) { if (!c.length) return []; return [L([c[0], { x: c[0].x + 10, y: c[0].y - 14 }], { style: "solid", size: 1, color: a.renk }), T(c[0].x + 10, c[0].y - 14, fmt(k, o.points[0].value), { renk: a.yaziRenk, bg: a.renk, pad: 5, padY: 3, baseline: "middle", boyut: a.yaziBoyut, olay: true })]; } });
ekle({ ad: "fiyatNotu", etiket: "Fiyat notu", grup: "yazi", alt: "Yazı ve notlar", ikon: "⊸", adim: 2, ayar: { renk: "#2962ff", kalinlik: 1, stil: "solid", yaziRenk: "#ffffff", yaziBoyut: 12 }, alanlar: ["cizgi"],
  ciz({ c, a, k, o }) { if (c.length < 2) return []; return [C(c[0].x, c[0].y, 4, a.renk, null, false), L([c[0], c[1]], cs(a)), T(c[1].x, c[1].y, fmt(k, o.points[0].value), { renk: a.yaziRenk, bg: a.renk, pad: 5, padY: 3, align: "center", baseline: "middle", boyut: a.yaziBoyut, olay: true })]; } });
ekle({ ad: "balon", etiket: "Balon (açıklama)", grup: "yazi", alt: "Yazı ve notlar", ikon: "💬", adim: 2, yaziIste: true, ayar: { ...METIN, yazi: "Açıklama", yaziRenk: "#ffffff", arkaplan: true, arkaplanRenk: "#2962ff", kenarlik: false }, alanlar: ["metin"],
  ciz({ c, a }) { if (c.length < 2) return []; return [L([c[0], c[1]], { style: "solid", size: 1, color: a.arkaplanRenk }), C(c[0].x, c[0].y, 3, a.arkaplanRenk, null, false), metinSekli(c[1].x, c[1].y, a, { align: "center", baseline: "middle" })]; } });
ekle({ ad: "isaret", etiket: "İşaret", grup: "yazi", alt: "Yazı ve notlar", ikon: "📍", adim: 1, yaziIste: true, ayar: { ...METIN, yazi: "", yaziRenk: "#ffffff", isaretRenk: "#2962ff" }, alanlar: ["metin"],
  ciz({ c, a }) {
    if (!c.length) return [];
    const { x, y } = c[0], s = [C(x, y - 18, 9, a.isaretRenk), P([{ x: x - 6, y: y - 12 }, { x: x + 6, y: y - 12 }, { x, y }], a.isaretRenk)];
    if (a.yazi) s.push(metinSekli(x, y - 32, { ...a, arkaplan: true, arkaplanRenk: a.isaretRenk }, { align: "center" }));
    return s;
  } });
ekle({ ad: "bayrak", etiket: "Bayrak", grup: "yazi", alt: "Yazı ve notlar", ikon: "⚑", adim: 1, ayar: { renk: "#2962ff" }, alanlar: ["renk"],
  ciz({ c, a }) { if (!c.length) return []; const { x, y } = c[0]; return [L([{ x, y }, { x, y: y - 28 }], { style: "solid", size: 2, color: a.renk }), P([{ x, y: y - 28 }, { x: x + 18, y: y - 23 }, { x, y: y - 17 }], a.renk)]; } });
ekle({ ad: "okYukari", etiket: "Yukarı ok", grup: "yazi", alt: "Oklar", ikon: "⬆", adim: 1, ayar: { renk: "#089981", ...YAZI, yaziRenk: "#089981", yaziBoyut: 12 }, alanlar: ["renk", "yazi"],
  ciz({ c, a }) { if (!c.length) return []; const { x, y } = c[0]; const s = [P([{ x, y }, { x: x + 9, y: y + 10 }, { x: x + 4, y: y + 10 }, { x: x + 4, y: y + 22 }, { x: x - 4, y: y + 22 }, { x: x - 4, y: y + 10 }, { x: x - 9, y: y + 10 }], a.renk)]; if (a.yazi) s.push(T(x, y + 26, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, align: "center", baseline: "top" })); return s; } });
ekle({ ad: "okAsagi", etiket: "Aşağı ok", grup: "yazi", alt: "Oklar", ikon: "⬇", adim: 1, ayar: { renk: "#f23645", ...YAZI, yaziRenk: "#f23645", yaziBoyut: 12 }, alanlar: ["renk", "yazi"],
  ciz({ c, a }) { if (!c.length) return []; const { x, y } = c[0]; const s = [P([{ x, y }, { x: x + 9, y: y - 10 }, { x: x + 4, y: y - 10 }, { x: x + 4, y: y - 22 }, { x: x - 4, y: y - 22 }, { x: x - 4, y: y - 10 }, { x: x - 9, y: y - 10 }], a.renk)]; if (a.yazi) s.push(T(x, y - 26, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, align: "center", baseline: "bottom" })); return s; } });
ekle({ ad: "okCizgisi", etiket: "Ok", grup: "yazi", alt: "Oklar", ikon: "➔", adim: 2, ayar: { ...CIZGI, ...YAZI, yaziBoyut: 12 }, alanlar: ["cizgi", "yazi"],
  ciz({ c, a }) { if (c.length < 2) return []; const s = [L([c[0], c[1]], cs(a)), P(okBasi(c[0], c[1], 10 + a.kalinlik * 2), a.renk, null, false)]; if (a.yazi) s.push(T(c[0].x, c[0].y + 4, a.yazi, { renk: a.yaziRenk, boyut: a.yaziBoyut, align: "center", baseline: "top" })); return s; } });

export const GRUPLAR = [
  { ad: "cizgiler", etiket: "Trend çizgisi araçları", ikon: "╱" },
  { ad: "fib", etiket: "Gann ve Fibonacci araçları", ikon: "𝐅" },
  { ad: "desen", etiket: "Formasyonlar", ikon: "⋀⋁" },
  { ad: "tahmin", etiket: "Tahmin ve ölçüm araçları", ikon: "⇳" },
  { ad: "sekil", etiket: "Geometrik şekiller", ikon: "▭" },
  { ad: "firca", etiket: "Fırçalar", ikon: "🖌" },
  { ad: "yazi", etiket: "Not ve açıklama araçları", ikon: "T" },
];
export const ARAC = Object.fromEntries(ARACLAR.map(t => [t.ad, t]));

// Shift basılıyken çizim düz olur: yeni nokta bir öncekine göre tam yatay ya da tam dikey oturur.
// 1 = yalnızca ilk kenar (kanallarda taban çizgisi), "hepsi" = her kenar (çoklu çizgi).
// Fib düzeltmesi, dikdörtgen gibi araçlarda yatay kilit çizimi sıfır yüksekliğe indireceği için yok.
export const DUZLESTIR = {
  trend: 1, isin: 1, bilgi: 1, uzatilmis: 1, trendAcisi: 1, regresyon: 1, paralelKanal: 1, duzUstAlt: 1, ayrikKanal: 1,
  fibKanal: 1, fibUzatma: 1, tahmin: 1, okCizgisi: 1, fiyatNotu: 1, cokluCizgi: "hepsi", yol: "hepsi",
};
export const DUZ = { uygula: null, surukle: null };
export const SECIM = new Set(); // Ctrl+sürükle ile çoklu seçilen çizimlerin kimlikleri (tutamaçları gösterilir) // CizimYoneticisi doldurur (hangi grafikte çizildiğini o bilir)

// Ek tutamaçlar (kenar ortaları vb.): KLineChart yalnızca noktalarda tutamaç çizer. Çizim üstündeyken ya da seçiliyken
// varsayılan tutamaç görünümüyle çizilir; anahtar hangi noktanın zamanını (xi) ve fiyatını (yi) oynattığını taşır,
// sürüklemeyi cizim.js (onPressedMoving) uygular.
export const TUTAMAC = "tutamac|";
export function tutamacCoz(key) {
  if (typeof key !== "string" || !key.startsWith(TUTAMAC)) return null;
  const [, x, y] = key.split("|"), l = v => (v ? v.split(",").map(Number) : []);
  return { xi: l(x), yi: l(y) };
}
function tutamacSekilleri(t, { chart, overlay: o, coordinates: c, bounding: b }, a) {
  const st = chart.getChartStore?.(); if (!st) return [];
  const uzerinde = i => i?.overlay?.id === o.id && i.figureType !== "none";
  if (!uzerinde(st.getHoverOverlayInfo()) && !uzerinde(st.getClickOverlayInfo())) return [];
  const n = { ...(chart.getStyles?.().overlay?.point || {}), ...(o.styles?.point || {}) };
  return (t.tutamaclar({ c, a, b }) || []).map(h => ({
    ...C(h.x, h.y, n.radius ?? 5, n.color || "#1677ff", { color: n.borderColor || "rgba(22,119,255,0.35)", size: n.borderSize ?? 1 }),
    key: `${TUTAMAC}${h.xi.join(",")}|${h.yi.join(",")}`,
  }));
}

// KLineChart'a kaydet
export function araclariKaydet() {
  for (const t of ARACLAR) {
    klinecharts.registerOverlay({
      name: "tv_" + t.ad,
      totalStep: t.surekli ? 2 : t.adim + 1,
      drawingMode: t.surekli ? "continuous" : "step",
      needDefaultPointFigure: !t.surekli,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: params => {
        const o = params.overlay, a = { ...t.ayar, ...(o.extendData?.ayar || {}) };
        let sekiller;
        try { sekiller = t.ciz({ c: params.coordinates, b: params.bounding, a, k: params.chart, o }) || []; }
        catch (e) { console.warn(t.ad, e); return []; }
        if (t.tutamaclar && o.currentStep === -1) sekiller = [...sekiller, ...tutamacSekilleri(t, params, a)];
        if (SECIM.size && SECIM.has(o.extendData?.kimlik)) {
          const c = params.coordinates, uclar = t.surekli && c.length > 2 ? [c[0], c[c.length - 1]] : c;
          sekiller = [...sekiller, ...uclar.map(p => C(p.x, p.y, 4.5, "#ffffff", { color: "#2962ff", size: 1.5 }, false))];
        }
        return sekiller;
      },
      createYAxisFigures: t.yEksen ? ({ overlay, coordinates, bounding, chart }) => {
        const a = { ...t.ayar, ...(overlay.extendData?.ayar || {}) };
        if (!a.fiyatEtiketi || !coordinates.length) return [];
        return [T(0, coordinates[0].y, fmt(chart, overlay.points[0].value), { renk: "#fff", bg: a.renk, pad: 4, padY: 3, baseline: "middle", yaricap: 2 })];
      } : null,
      // Bitmiş çizimin noktası sürüklenirken: aracın kendi kuralı, sonra Shift ile düzleştirme
      performEventPressedMove: (t.hareket || DUZLESTIR[t.ad]) ? p => { t.hareket?.(p); if (DUZLESTIR[t.ad]) DUZ.surukle?.(t, p); } : null,
      performEventMoveForDrawing: DUZLESTIR[t.ad] ? p => DUZ.uygula?.(t, p) : null,
    });
  }
}
