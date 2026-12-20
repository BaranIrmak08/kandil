// Gösterge çalıştırıcısı: .js gösterge dosyalarını yükler, KLineChart'a kaydeder, hesaplar ve çizer.
// Bir gösterge dosyası:  export default { ad, kisa, panel, girdiler: { ... girdi.sayi(14) ... }, hesap({ mum, g, ta, ciz, ... }) { ... } }
import { ta } from "./ta.js";
import { trMetin, TF } from "./yardim.js";
import * as veri from "./veri.js";

const NA = NaN;
const na = v => v === undefined || v === null || Number.isNaN(v);

// ---------- Girdiler (input.*) ----------
export const girdi = {
  sayi: (v, ad, o = {}) => ({ tip: "sayi", v, ad, adim: 1, ...o }),
  ondalik: (v, ad, o = {}) => ({ tip: "sayi", v, ad, adim: 0.1, ...o }),
  secim: (v, secenekler, ad, o = {}) => ({ tip: "secim", v, secenekler, ad, ...o }),
  renk: (v, ad, o = {}) => ({ tip: "renk", v, ad, ...o }),
  onay: (v, ad, o = {}) => ({ tip: "onay", v, ad, ...o }),
  yazi: (v, ad, o = {}) => ({ tip: "yazi", v, ad, ...o }),
  kaynak: (v = "close", ad = "Kaynak", o = {}) => ({ tip: "kaynak", v, ad, ...o }),
  zaman: (v = "", ad = "Zaman dilimi", o = {}) => ({ tip: "zaman", v, ad, ...o }),
  sembol: (v = "", ad = "Sembol", o = {}) => ({ tip: "sembol", v, ad, ...o }),
};
window.girdi = girdi;
export const KAYNAKLAR = [["close", "Kapanış"], ["open", "Açılış"], ["high", "Yüksek"], ["low", "Düşük"], ["hl2", "hl2"], ["hlc3", "hlc3"], ["ohlc4", "ohlc4"], ["hlcc4", "hlcc4"]];

// ---------- Renk yardımcıları ----------
export const renk = {
  saydam(r, a) {
    if (!r) return r;
    const m = String(r).match(/^#([0-9a-f]{6})$/i);
    if (m) { const n = parseInt(m[1], 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
    const x = String(r).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return x ? `rgba(${x[1]},${x[2]},${x[3]},${a})` : r;
  },
  rgb: (r, g, b, a = 1) => `rgba(${r},${g},${b},${a})`,
  // İki renk arasında geçiş (color.from_gradient)
  gecis(v, alt, ust, r1, r2) {
    const t = Math.max(0, Math.min(1, (v - alt) / ((ust - alt) || 1))), p = c => { const m = String(c).match(/[0-9a-f]{2}/gi); return m ? m.slice(0, 3).map(h => parseInt(h, 16)) : [0, 0, 0]; };
    const a = p(r1), b = p(r2); return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",")})`;
  },
};

// ---------- Mum verisi ve seanslar ----------
function mumHazirla(liste) {
  const n = liste.length, m = { n, open: new Array(n), high: new Array(n), low: new Array(n), close: new Array(n), volume: new Array(n), time: new Array(n), alim: new Array(n) };
  for (let i = 0; i < n; i++) { const x = liste[i], h = x.ham || x; m.open[i] = x.open; m.high[i] = x.high; m.low[i] = x.low; m.close[i] = x.close; m.volume[i] = x.volume ?? 0; m.time[i] = x.timestamp; m.alim[i] = h.ab ?? NaN; }
  // Order flow: agresif alım (taker buy) ve satım hacmi, delta. Yalnızca Binance'te dolu, diğerlerinde NaN.
  m.satim = m.alim.map((a, i) => m.volume[i] - a);
  m.delta = m.alim.map((a, i) => 2 * a - m.volume[i]);
  m.hl2 = m.high.map((h, i) => (h + m.low[i]) / 2);
  m.hlc3 = m.high.map((h, i) => (h + m.low[i] + m.close[i]) / 3);
  m.ohlc4 = m.high.map((h, i) => (m.open[i] + h + m.low[i] + m.close[i]) / 4);
  m.hlcc4 = m.high.map((h, i) => (h + m.low[i] + 2 * m.close[i]) / 4);
  return m;
}
// MT5 sembollerinde gün New York 17:00'de başlar (sunucu saati = NY+7 → sunucu gece yarısı), kriptoda UTC 00:00
const nyBicim = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric" });
const nyOnbellek = new Map();
function nyFark(t) { // NY yerel - UTC (ms), saat başına önbellek
  const k = Math.floor(t / 36e5); if (nyOnbellek.has(k)) return nyOnbellek.get(k);
  const p = Object.fromEntries(nyBicim.formatToParts(new Date(k * 36e5)).map(x => [x.type, +x.value]));
  const f = Date.UTC(p.year, p.month - 1, p.day, p.hour) - k * 36e5; nyOnbellek.set(k, f); return f;
}
export function seansZamani(t, kaynak) { return kaynak === "mt5" ? t + nyFark(t) + 7 * 36e5 : t; } // "işlem günü saati"
function seanslar(m, kaynak) {
  const anahtar = (t, b) => { const z = seansZamani(t, kaynak), gun = Math.floor(z / 864e5); if (b === "gun") return gun; if (b === "hafta") return Math.floor((gun + 3) / 7); const d = new Date(z); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const s = { anahtar };
  for (const b of ["gun", "hafta", "ay"]) s[b] = m.time.map((t, i) => i === 0 || anahtar(t, b) !== anahtar(m.time[i - 1], b));
  return s;
}

// ---------- Başka sembol / zaman dilimi (request.security) ----------
// Pine'daki gibi (lookahead kapalı): geçmiş çubuklarda yalnızca o çubuğun kapanışında KAPANMIŞ dış çubuk kullanılır,
// son çubukta oluşmakta olan dış çubuk. Tekrar oynatmada veri tekrar noktasında kesilir, oluşmakta olan dış çubuk
// o ana kadarki mumlardan yeniden kurulur; böylece gösterge geleceği göremez.
const disOnbellek = new Map();
// Dış çubuğun bitişi: sonraki çubuğun açılışı biliniyorsa o. Yoksa takvimle: ay sabit 30 gün değil (31 günlük ayda son gün
// tam ay görünüyordu, R3) ve MT5 aylık mumu önceki ayın son günü 21:00/22:00 UTC'de açılır (P3-ek). Ay ve haftada yaz saati
// ve kurum saati farkına karşı 3 saat pay: çubuk erken "kapandı" sayılıp geleceği göstermesin.
const SAAT = 36e5;
function cubukBitis(t, tf, sonraki) {
  if (sonraki != null) return sonraki;
  const b = tf.slice(-1), n = parseInt(tf) || 1;
  if (b === "M") { const d = new Date(t + 3 * 864e5), bas = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) + (t - bas) + 3 * SAAT; }
  if (b === "w") return t + n * 6048e5 + SAAT;
  return t + (TF[tf]?.ms || 6e4);
}
// [bas, sinir) aralığındaki işlemlerden kısmi çubuk: yalnızca sınırdan önce KAPANMIŞ 1 saatlik mumlar, uçlar 1 dakikalık
// mumlarla. Grafiğin kendi zaman dilimindeki mumlar kullanılmaz: dış sembolün mumları başka saatte açılınca (XAU 4s 09:00
// ↔ BTC 4s 08:00) sınırdan önce açılıp sonra kapanan mum tamamıyla girip 3 saat geleceği gösteriyordu (R2).
async function kismiCubuk(getir, ad, bas, sinir) {
  if (!(sinir > bas)) return null;
  const saatler = (await getir(ad, "1h", sinir - 1, Math.ceil((sinir - bas) / SAAT) + 2)).filter(x => x.t >= bas && x.t + SAAT <= sinir);
  const dakika = async (a, b) => b > a ? (await getir(ad, "1m", b - 1, Math.ceil((b - a) / 6e4) + 2)).filter(x => x.t >= a && x.t + 6e4 <= b) : [];
  const parca = saatler.length
    ? [...await dakika(bas, saatler[0].t), ...saatler, ...await dakika(saatler.at(-1).t + SAAT, sinir)]
    : await dakika(bas, sinir);
  if (!parca.length) return null;
  parca.sort((x, y) => x.t - y.t);
  return { t: bas, o: parca[0].o, h: Math.max(...parca.map(x => x.h)), l: Math.min(...parca.map(x => x.l)), c: parca.at(-1).c, v: parca.reduce((a, x) => a + (x.v || 0), 0) };
}
async function disGetir(ad, tf, n, sinir) {
  if (!sinir) return veri.mumlar(ad, tf, null, n);
  // Sınırda açılan çubuk (tamamen gelecek) gelmesin; yoksa sınırdan önceki oluşmakta olan çubuk tam sanılıyordu
  const liste = (await veri.mumlar(ad, tf, sinir - 1, n)).filter(x => x.t < sinir);
  if (!liste.length) return liste;
  const son = liste.at(-1);
  if (cubukBitis(son.t, tf, null) <= sinir) return liste;
  // Sınırda oluşmakta olan çubuk: kaynaktaki tamamlanmış hâli geleceği içerir, sınıra kadarki mumlardan kur
  const kismi = await kismiCubuk((a, t, b, k) => veri.mumlar(a, t, b, k), ad, son.t, sinir);
  return kismi ? liste.slice(0, -1).concat(kismi) : liste.slice(0, -1);
}
// Tekrar kesme sınırı: grafikteki son çubuğun gerçek kapanışı (sonraki çubuğun açılışı). Bilinmiyorsa takvimle, erken
// tarafta kalarak (1M sabit 30 gün sayılınca Şubat'ta sınır 3 Mart oluyor, Mart mumu içeri giriyordu, P3-ek)
export function tekrarSiniri(h, t) {
  const sonraki = h.tekrar?.tam?.find(x => x.timestamp > t);
  // Sonraki çubuğun açılışı hafta sonu ve seans arasında çok geçtir (cuma 21:00 çubuğunun sınırı pazar 21:00 oluyordu):
  // takvim bitişiyle karşılaştırılır, erken olan alınır (Y3)
  if (sonraki) return Math.min(sonraki.timestamp, cubukBitis(t, h.tf, null));
  const tf = h.tf, b = tf.slice(-1);
  return b === "M" ? cubukBitis(t, tf, null) - 6 * SAAT : b === "w" ? cubukBitis(t, tf, null) - 2 * SAAT : t + (TF[tf]?.ms || 6e4);
}
const disKapanis = (liste, j, tf) => Math.min(liste[j + 1]?.t ?? Infinity, cubukBitis(liste[j].t, tf, null));
async function disVeri(ad, tf, m, h) {
  const cms = TF[h.tf]?.ms || 6e4, sinir = h.tekrar && m.n ? tekrarSiniri(h, m.time[m.n - 1]) : null;
  const anahtar = `${ad}|${tf}|${sinir || ""}`, simdi = Date.now();
  let k = disOnbellek.get(anahtar);
  const n0 = Math.ceil(((m.time.at(-1) - m.time[0]) / (TF[tf]?.ms || 6e4)) + 50);
  const n = Number.isFinite(n0) ? Math.min(5000, Math.max(300, n0)) : 300;  // grafik henüz boşken NaN gidiyordu
  if (!k || simdi - k.zaman > 15e3 || k.n < n) {  // kısa liste uzun geçmiş isteyen grafiğe verilmesin (R12)
    k = { zaman: simdi, n, is: disGetir(ad, tf, n, sinir) }; disOnbellek.set(anahtar, k);
    if (disOnbellek.size > 60) disOnbellek.delete(disOnbellek.keys().next().value);
  }
  const liste = await k.is, ms = TF[tf]?.ms || 6e4, ay = tf.endsWith("M");
  const o = { open: [], high: [], low: [], close: [], volume: [], time: [] }; let j = -1;
  for (let i = 0; i < m.n; i++) {
    const t = m.time[i];
    if (i < m.n - 1) {
      // Geçmiş çubuk: kapanışı bu çubuğun kapanışından sonra olmayan en son dış çubuk
      // Bu çubuğun kapanışı: sonrakinin açılışı ile takvim bitişinin erkeni. Yalnızca sonrakinin açılışı alınınca hafta sonu
      // ve seans arasında cuma çubuğu pazara kadar kapanan dış mumları alıyordu (47 saat ileri, Y3)
      const kapanis = Math.min(m.time[i + 1], cubukBitis(t, h.tf, null));
      while (j + 1 < liste.length && disKapanis(liste, j + 1, tf) <= kapanis) j++;
    } else {
      // Son çubuk: o anda açık olan dış çubuk (canlıda oluşmakta olan, tekrar oynatmada yeniden kurulan). Küçük dilimde
      // grafik çubuğu içinde açılan en son dış çubuk (1s grafikte 15d: 10:00 değil 10:45) (R5). Tekrarda liste zaten sınırda kesik.
      while (j + 1 < liste.length && liste[j + 1].t < t + cms) j++;
    }
    const x = j >= 0 ? liste[j] : null;
    o.open.push(x ? x.o : NA); o.high.push(x ? x.h : NA); o.low.push(x ? x.l : NA); o.close.push(x ? x.c : NA); o.volume.push(x ? x.v : NA); o.time.push(x ? x.t : NA);
  }
  o.hl2 = o.high.map((h, i) => (h + o.low[i]) / 2); o.hlc3 = o.high.map((h, i) => (h + o.low[i] + o.close[i]) / 3); o.ohlc4 = o.high.map((h, i) => (o.open[i] + h + o.low[i] + o.close[i]) / 4);
  o.n = o.close.length;
  return o;
}

// ---------- Order flow: footprint verisi (veri.akis) ----------
// Sunucu işlemleri yalnızca bellekte tutar. Burada her gösterge örneği için son cevap saklanır; hesap her
// çağrıldığında en fazla saniyede bir yeni veri istenir, gelince grafik yeniden çizilir.
const akisDurumlari = new WeakMap();
const GUZEL = [1, 2, 2.5, 5, 10];
export function guzelAdim(x, enAz = 0) {
  if (!(x > 0)) return enAz || 1;
  const us = Math.pow(10, Math.floor(Math.log10(x)));
  const a = GUZEL.find(g => g * us >= x) * us;
  return Math.max(a, enAz);
}
function akisVeri(h, orn, m, { adim = 0, saat = 2 } = {}) {
  if (!h.s || !["binance", "vadeli"].includes(h.s.kaynak))
    return { hata: "Order flow yalnızca Binance (spot ve vadeli) sembollerinde çalışır: MT5 alıcı/satıcı ayrımı vermiyor.", mumlar: new Map(), adim: 0 };
  let d = akisDurumlari.get(orn);
  // Otomatik fiyat adımı: son 200 mumun ortalama boyunun ~1/14'ü; sembol ya da zaman dilimi değişmedikçe sabit.
  // Mumlar henüz gelmediyse (ilk hesap) adım hesaplanmaz, beklenir.
  const tik = Math.pow(10, -(h.s.ondalik ?? 2));
  const temel = `${h.s.ad}|${h.tf}`;
  if (!adim && m.n < 30 && !(d?.temel === temel && d.otoAdim)) return { mumlar: new Map(), adim: tik, durum: null };
  if (!adim) {
    if (d?.temel === temel && d.otoAdim) adim = d.otoAdim;
    else {
      const bas = Math.max(0, m.n - 200); let top = 0, say = 0;
      for (let i = bas; i < m.n; i++) { top += m.high[i] - m.low[i]; say++; }
      adim = guzelAdim(say ? top / say / 14 : tik, tik);
    }
  }
  const anahtar = `${temel}|${adim}|${saat}`;
  if (!d || d.anahtar !== anahtar) {
    d = { anahtar, temel, otoAdim: adim, adim, mumlar: new Map(), durum: null, son: 0, tamAlindi: false, bekliyor: false, hata: null };
    akisDurumlari.set(orn, d);
  }
  const simdi = Date.now();
  if (!d.bekliyor && !h.tekrar && simdi - d.son > 1000) {
    d.bekliyor = true; d.son = simdi;
    const tam = !d.tamAlindi;
    const bas = tam ? 0 : (m.time[Math.max(0, m.n - 2)] ?? 0);
    const q = new URLSearchParams({ s: h.s.ad, tf: h.tf, adim, saat, bas });
    fetch("/api/akis?" + q).then(r => r.json()).then(v => {
      if (akisDurumlari.get(orn) !== d) return;
      if (v.hata) { d.hata = v.hata; return; }
      d.hata = null;
      if (tam) d.mumlar.clear();
      for (const x of v.mumlar) d.mumlar.set(x.t, x.s);
      d.durum = v.durum;
      if (!v.durum.yukleniyor) d.tamAlindi = true;
      orn.h.uyg.gostergeler.guncelle(orn.h, orn, false);
      // Geçmiş inerken fiyat akmasa da ilerlemeyi göstermek için tekrar sor
      if (v.durum.yukleniyor) setTimeout(() => akisDurumlari.get(orn) === d && orn.h.uyg.gostergeler.guncelle(orn.h, orn, false), 1200);
    }).catch(e => { d.hata = "order flow verisi alınamadı: " + e.message; }).finally(() => { d.bekliyor = false; });
  }
  return d;
}

// ---------- Çizim kaydedici (ciz.*) ----------
function cizici() {
  const k = { cizgiler: [], yataylar: [], dolgular: [], sekiller: [], arkaplanlar: [], mumRenkleri: [], etiketler: [], cizgiNesneleri: [], kutular: [], tablolar: [], cokluCizgiler: [], serbestler: [], alarmlar: [] };
  const ad = (o, varsayilan) => o.ad || varsayilan;
  return {
    kayit: k,
    // plot: stil = cizgi | cizgiKirik | adim | histogram | sutun | daire | arti | alan | alanKirik
    cizgi(seri, o = {}) { const h = { tur: "cizgi", seri, stil: "cizgi", renk: "#2962ff", kalinlik: 1, cizgiStil: "duz", taban: 0, kayma: 0, goster: true, ...o }; h.ad = ad(o, `Çizim ${k.cizgiler.length + 1}`); k.cizgiler.push(h); return h; },
    // hline
    yatay(deger, o = {}) { const h = { tur: "yatay", deger, renk: "#787b86", kalinlik: 1, cizgiStil: "kesik", ...o }; h.ad = ad(o, `Seviye ${k.yataylar.length + 1}`); k.yataylar.push(h); return h; },
    // fill: iki çizim (cizgi/yatay) ya da sabit fiyat arası
    dolgu(a, b, r, o = {}) { const h = { tur: "dolgu", a, b, renk: r || "rgba(41,98,255,0.1)", ...o }; h.ad = ad(o, `Dolgu ${k.dolgular.length + 1}`); k.dolgular.push(h); return h; },
    // plotshape / plotchar: kosul doğru (ya da sayı) olan çubuklarda şekil
    sekil(kosul, o = {}) { const h = { tur: "sekil", kosul, sekil: "daire", konum: "ust", renk: "#2962ff", boyut: "normal", kayma: 0, ...o }; h.ad = ad(o, `Şekil ${k.sekiller.length + 1}`); k.sekiller.push(h); return h; },
    karakter(kosul, karakter, o = {}) { return this.sekil(kosul, { ...o, karakter }); },
    // plotarrow: pozitif değer yukarı ok (çubuğun altında), negatif aşağı ok
    ok(seri, o = {}) { return this.sekil(seri, { sekil: "okSeri", ...o }); },
    // bgcolor
    arkaplan(r, o = {}) { k.arkaplanlar.push({ renk: r, kayma: 0, ...o }); },
    // barcolor
    mumRengi(r) { k.mumRenkleri.push(r); },
    // label.new
    etiket(o) { const h = { stil: "asagi", renk: "#2962ff", yaziRenk: "#ffffff", boyut: 12, ...o }; k.etiketler.push(h); return h; },
    // line.new
    cizgiNesnesi(o) { const h = { renk: "#2962ff", kalinlik: 1, cizgiStil: "duz", uzat: "yok", ...o }; k.cizgiNesneleri.push(h); return h; },
    // box.new
    kutu(o) { const h = { renk: "#2962ff", dolgu: "rgba(41,98,255,0.15)", kalinlik: 1, cizgiStil: "duz", yaziRenk: "#d1d4dc", yaziBoyut: 12, ...o }; k.kutular.push(h); return h; },
    // table.new
    tablo(o) { const h = { konum: "sagUst", hucreler: [], arka: "rgba(30,34,45,0.9)", kenar: "#2a2e39", yaziRenk: "#d1d4dc", yaziBoyut: 12, ...o }; k.tablolar.push(h); return h; },
    // polyline.new
    cokluCizgi(noktalar, o = {}) { const h = { noktalar, renk: "#2962ff", kalinlik: 1, cizgiStil: "duz", kapali: false, dolgu: null, ...o }; k.cokluCizgiler.push(h); return h; },
    // Her şey için: tuvale doğrudan çizim
    serbest(f) { k.serbestler.push(f); },
    // alertcondition / alert
    alarm(kosul, mesaj, o = {}) { k.alarmlar.push({ kosul, mesaj, ...o }); },
  };
}

// ---------- Tanımlar ve örnekler ----------
export const TANIMLAR = {};      // id -> tanım
export const ORNEKLER = new Map(); // uid -> örnek (grafikteki gösterge)
const kayitli = new Set();
export const kodAdi = id => "tvj_" + id.replace(/[^a-zA-Z0-9]/g, "_");

export function tanimGecerliMi(t) {
  if (!t || typeof t !== "object") return "Dosya 'export default { ... }' ile bir gösterge vermeli";
  if (!t.ad) return "Göstergenin adı (ad) yok";
  if (typeof t.hesap !== "function") return "hesap(...) işlevi yok";
  return null;
}

export function tanimKaydet(id, t, kaynakYolu) {
  t.id = id; t.yol = kaynakYolu; t.kisa ||= t.ad; t.panel ||= "alt"; t.girdiler ||= {}; t.kategori ||= id.startsWith("benim/") ? "benim" : "diger";
  TANIMLAR[id] = t;
  const ad = kodAdi(id);
  if (kayitli.has(ad)) return; // KLineChart'a bir kez kaydedilir; hesap her seferinde TANIMLAR'dan okunur
  kayitli.add(ad);
  klinecharts.registerIndicator({
    name: ad, shortName: t.kisa, precision: 2, calcParams: [], figures: [],
    series: t.panel === "alt" ? "normal" : t.panel === "ana_ayri" ? "volume" : "price",
    calc: (liste, ind) => hesapla(ind, liste),
    draw: p => { const orn = ORNEKLER.get(p.indicator.extendData?.uid); if (orn) ciz(orn, p); return true; },
  });
}

// Kaynak girdisi: "close" gibi mum alanı ya da "@<gösterge kimliği>:<çizgi adı>" (göstergenin üstüne gösterge)
export const kaynakCoz = v => { if (typeof v !== "string" || !v.startsWith("@")) return null; const i = v.indexOf(":"); return i < 0 ? null : { kimlik: v.slice(1, i), ad: v.slice(i + 1) }; };
async function kaynakSerisi(orn, v, m) {
  const r = kaynakCoz(v); if (!r) return m[v] || m.close;
  const kaynak = orn.h?._gost?.find(x => x.kimlik === r.kimlik);
  // Kaynak şu an yeniden hesaplanıyorsa bitmesini bekle (yoksa eski sonuçla hesaplanıp bir kez daha hesaplanırdı)
  if (kaynak?._hesapSozu) await Promise.race([kaynak._hesapSozu, new Promise(r => setTimeout(r, 3000))]);
  (orn._kaynakDamga ||= {})[r.kimlik] = kaynak?.damga;
  const c = kaynak?.sonuc?.kayit.cizgiler.find(x => x.ad === r.ad), sm = kaynak?.sonuc?.m;
  const bos = () => new Array(m.n).fill(NaN);
  if (!c || !sm) return bos();
  const deg = j => { const x = Array.isArray(c.seri) ? c.seri[j] : c.seri; return typeof x === "number" ? x : NaN; };
  if (sm.n === m.n && sm.time[0] === m.time[0]) return Array.from({ length: m.n }, (_, i) => deg(i));
  const yer = new Map(); for (let j = 0; j < sm.n; j++) yer.set(sm.time[j], j); // veri değişmiş: zamana göre hizala
  return Array.from({ length: m.n }, (_, i) => { const j = yer.get(m.time[i]); return j == null ? NaN : deg(j); });
}

// Bir örneğin hesabını yap (KLineChart her veri değişiminde çağırır)
async function hesapla(ind, liste) {
  const orn = ORNEKLER.get(ind.extendData?.uid); if (!orn) return liste.map(() => ({}));
  const t = TANIMLAR[orn.id]; if (!t) return liste.map(() => ({}));
  const m = mumHazirla(liste), h = orn.h, c = cizici();
  const hesapNo = (orn._hesapNo = (orn._hesapNo || 0) + 1);
  const basDurum = { tekrar: h.tekrar, nesil: h.nesil };  // hesap sürerken tekrar bittiyse alarm denetlenmez (P5)  // geç biten eski hesap yeninin üstüne yazmasın (R6)
  let hesapBitti; const soz = orn._hesapSozu = new Promise(r => (hesapBitti = r));
  const g = {};
  for (const [k, d] of Object.entries(t.girdiler)) {
    let v = orn.girdi[k] ?? d.v;
    // Negatif ya da kesirli uzunluk Momentum/ROC'a geleceği okutuyordu: sınırlara kırp, tam sayı girdisini yuvarla (R25)
    if (d.tip === "sayi" && typeof v === "number") { if (d.min != null) v = Math.max(d.min, v); if (d.max != null) v = Math.min(d.max, v); if ((d.adim ?? 1) >= 1 && Number.isInteger(d.v)) v = Math.round(v); }
    g[k] = d.tip === "kaynak" ? await kaynakSerisi(orn, v, m) : v; g["_" + k] = v;
  }
  const baglam = {
    mum: m, g, ta, ciz: c, renk, n: m.n,
    sembol: { ad: h.s?.ad, kaynak: h.s?.kaynak, ondalik: h.s?.ondalik, tur: h.s?.tur, aciklama: h.s?.aciklama },
    tf: { kod: h.tf, ms: TF[h.tf]?.ms, ...(TF[h.tf] || {}) },
    seans: seanslar(m, h.s?.kaynak),
    veri: { sembol: (ad, tf = h.tf) => disVeri(ad, tf || h.tf, m, h), akis: (o = {}) => akisVeri(h, orn, m, o) },
    bicim: v => fiyatYaz(orn, v),
    orn,
  };
  try {
    await t.hesap(baglam);
    orn.hata = null;
  } catch (e) {
    orn.hata = (e && e.message) || String(e);
    console.warn(`Gösterge hatası (${t.ad}):`, e);
    orn.olay?.("hata", orn.hata, e);
  }
  if (hesapNo !== orn._hesapNo) { hesapBitti(); return liste.map(() => ({})); }
  orn.sonuc = { kayit: c.kayit, m };
  orn.damga = (orn.damga || 0) + 1; // üstündeki göstergeler bununla güncel olup olmadıklarını anlar
  hesapBitti(); if (orn._hesapSozu === soz) orn._hesapSozu = null;
  if (h.tekrar === basDurum.tekrar && h.nesil === basDurum.nesil) alarmKontrol(orn);
  // Fiyat ekseni aralığı için çizgi değerleri ve yatay seviyeler sonuca konur
  const K = c.kayit, cizgiler = K.cizgiler, yataylar = K.yataylar.filter(y => !orn.stil[y.ad]?.gizli);
  const anahtarlar = cizgiler.map((_, i) => "p" + i).concat(yataylar.map((_, i) => "y" + i)).join(",");
  if (anahtarlar !== orn._anahtarlar) {
    orn._anahtarlar = anahtarlar;
    const figurler = cizgiler.map((x, i) => ({ key: "p" + i, title: x.ad + ": ", type: "line", styles: () => ({ color: rengiCoz(orn.stil[x.ad]?.renk ?? x.renk, m.n - 1) || "#787b86" }) }))
      .concat(yataylar.map((_, i) => ({ key: "y" + i, type: "line", styles: () => ({ color: "rgba(0,0,0,0)" }) })));
    setTimeout(() => { try { h.k.overrideIndicator({ id: orn.uid, figures: figurler }); } catch {} }, 0);
  }
  const sonuc = new Array(m.n);
  for (let i = 0; i < m.n; i++) {
    const r = {};
    cizgiler.forEach((x, j) => { if (orn.stil[x.ad]?.gizli || x.olcekDisi) return; const v = Array.isArray(x.seri) ? x.seri[i - (x.kayma || 0)] : x.seri; r["p" + j] = na(v) ? null : v; });
    yataylar.forEach((y, j) => { r["y" + j] = orn.stil[y.ad]?.deger ?? y.deger; });
    sonuc[i] = r;
  }
  orn.olay?.("hesaplandi");
  return sonuc;
}

function alarmKontrol(orn) {
  const K = orn.sonuc.kayit, son = orn.sonuc.m.n - 1, zaman = orn.sonuc.m.time[son];
  if (!K.alarmlar.length || son < 0) return;
  // Her sembol/zaman diliminin ilk hesabında koşulu zaten doğru olan alarmlar yalnızca işaretlenir: açılışta ve sembol
  // değişince aynı çubuk için yeniden çalmasın; anahtarda sembol ve zaman dilimi de var (R11)
  const sk = `${orn.h?.s?.ad}|${orn.h?.tf}`, ilkHesap = !(orn._alarmHazir ||= new Set()).has(sk);
  orn._alarmHazir.add(sk);
  for (const a of K.alarmlar) {
    if (!orn.alarm?.[a.anahtar || a.mesaj]) continue;
    const v = Array.isArray(a.kosul) ? a.kosul[son] : a.kosul;
    if (!v || Number.isNaN(v)) continue;
    const anahtar = `${sk}|${a.anahtar || a.mesaj}|${zaman}`;
    if (orn._calanlar?.has(anahtar)) continue;
    (orn._calanlar ||= new Set()).add(anahtar);
    if (ilkHesap) continue;
    orn.olay?.("alarm", a.mesaj);
  }
}

// ---------- Çizim ----------
const KESIK = { duz: [], kesik: [6, 4], noktali: [1.5, 3] };
export function rengiCoz(r, i) { if (r == null) return null; if (Array.isArray(r)) return r[i] ?? null; if (typeof r === "function") return r(i); return r; }
const deger = (s, i) => (Array.isArray(s) ? s[i] : s);
export function fiyatYaz(orn, v) {
  if (na(v)) return "—";
  const t = TANIMLAR[orn.id], prec = t?.hassasiyet === "fiyat" || (t?.hassasiyet == null && t?.panel === "ana") ? (orn.h.s?.ondalik ?? 2) : (t?.hassasiyet ?? 2);
  return trMetin(Number(v).toFixed(prec));
}

function ciz(orn, { ctx, chart, bounding, xAxis, yAxis }) {
  const S = orn.sonuc; if (!S || !orn.gorunur) return;
  const K = S.kayit, m = S.m, n = m.n, stil = orn.stil;
  const r = chart.getVisibleRange(), bs = chart.getBarSpace();
  const X = i => xAxis.convertToPixel(i), Y = v => yAxis.convertToPixel(v);
  const yIcin = v => (na(v) ? NA : Y(v));
  // Ekranın sağındaki boş alan da (ileri kaydırılmış çizimler için) çizim aralığına girer
  const ilk = Math.max(0, r.from - 2), sonG = Math.max(r.to, Math.ceil(r.realTo ?? r.to)) + 2;
  const zamandanI = t => { if (t <= m.time[0]) return 0; if (t >= m.time[n - 1]) return n - 1 + Math.round((t - m.time[n - 1]) / ((TF[orn.h.tf]?.ms) || 6e4)); let a = 0, b = n - 1; while (a < b) { const c = (a + b + 1) >> 1; if (m.time[c] <= t) a = c; else b = c - 1; } return a; };
  const nokta = (i, z) => (z != null ? zamandanI(z) : i);
  const cizgiAyarla = (renkX, kal, st) => { ctx.strokeStyle = renkX; ctx.lineWidth = kal; ctx.setLineDash(KESIK[st] || []); };
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, bounding.width, bounding.height); ctx.clip();

  // Arkaplan (bgcolor)
  for (const a of K.arkaplanlar) for (let i = ilk; i <= Math.min(n - 1, sonG); i++) {
    const rk = rengiCoz(a.renk, i - (a.kayma || 0)); if (!rk) continue;
    ctx.fillStyle = rk; ctx.fillRect(X(i) - bs.bar / 2, 0, bs.bar + 0.5, bounding.height);
  }

  // Dolgular (fill)
  const serisi = (h, i) => (typeof h === "number" ? h : h.tur === "yatay" ? (stil[h.ad]?.deger ?? h.deger) : deger(h.seri, i - (h.kayma || 0)));
  const gizliMi = h => typeof h === "object" && stil[h.ad]?.gizli;
  for (const d of K.dolgular) {
    if (stil[d.ad]?.gizli || gizliMi(d.a) || gizliMi(d.b)) continue;
    const sabit = (typeof d.a === "number" || d.a.tur === "yatay") && (typeof d.b === "number" || d.b.tur === "yatay");
    const drk = stil[d.ad]?.renk;
    if (sabit) { const rk = drk || rengiCoz(d.renk, n - 1); if (!rk) continue; const y1 = Y(serisi(d.a, 0)), y2 = Y(serisi(d.b, 0)); ctx.fillStyle = rk; ctx.fillRect(0, Math.min(y1, y2), bounding.width, Math.abs(y2 - y1)); continue; }
    const kayma = Math.max(d.a.kayma || 0, d.b.kayma || 0);
    for (let i = ilk; i < Math.min(n - 1 + kayma, sonG); i++) {
      const a1 = serisi(d.a, i), b1 = serisi(d.b, i), a2 = serisi(d.a, i + 1), b2 = serisi(d.b, i + 1);
      if ([a1, b1, a2, b2].some(na)) continue;
      const rk = drk || rengiCoz(d.renk, i + 1 - kayma); if (!rk) continue;
      ctx.fillStyle = rk; ctx.beginPath(); ctx.moveTo(X(i), Y(a1)); ctx.lineTo(X(i + 1), Y(a2)); ctx.lineTo(X(i + 1), Y(b2)); ctx.lineTo(X(i), Y(b1)); ctx.closePath(); ctx.fill();
    }
  }

  // Yatay seviyeler (hline)
  for (const y of K.yataylar) {
    const s = stil[y.ad] || {}; if (s.gizli) continue;
    const py = Math.round(Y(s.deger ?? y.deger)) + 0.5;
    cizgiAyarla(s.renk || y.renk, s.kalinlik ?? y.kalinlik, s.cizgiStil || y.cizgiStil);
    ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(bounding.width, py); ctx.stroke();
  }
  ctx.setLineDash([]);

  // Çizgiler (plot)
  for (const p of K.cizgiler) {
    const s = stil[p.ad] || {}; if (s.gizli || p.gorunmez) continue;
    const st = s.stil || p.stil, kal = s.kalinlik ?? p.kalinlik, renkOz = s.renk, kayma = p.kayma || 0;
    const v = i => deger(p.seri, i - kayma), rk = i => renkOz || rengiCoz(p.renk, i - kayma);
    const bas = ilk, son = Math.min(n - 1 + Math.max(0, kayma), sonG);
    const taban = Y(p.taban ?? 0);
    if (st === "histogram" || st === "sutun") {
      const gen = st === "sutun" ? Math.max(1, bs.gapBar) : Math.max(1, kal);
      for (let i = bas; i <= son; i++) { const x = v(i); if (na(x)) continue; const c = rk(i); if (!c) continue; const y = Y(x); ctx.fillStyle = c; ctx.fillRect(Math.round(X(i) - gen / 2), Math.min(y, taban), gen, Math.max(1, Math.abs(taban - y))); }
      continue;
    }
    if (st === "daire" || st === "arti") {
      for (let i = bas; i <= son; i++) { const x = v(i); if (na(x)) continue; const c = rk(i); if (!c) continue; const px = X(i), py = Y(x), rr = Math.max(1.5, kal + 0.5);
        if (st === "daire") { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(px, py, rr, 0, 7); ctx.fill(); } else { cizgiAyarla(c, Math.max(1, kal), "duz"); ctx.beginPath(); ctx.moveTo(px - rr - 1, py); ctx.lineTo(px + rr + 1, py); ctx.moveTo(px, py - rr - 1); ctx.lineTo(px, py + rr + 1); ctx.stroke(); } }
      continue;
    }
    const kirik = st === "cizgiKirik" || st === "alanKirik", adim = st === "adim", alan = st === "alan" || st === "alanKirik";
    // Renk değiştikçe yeni parça: her parça kendi rengiyle çizilir
    let onceki = null;
    for (let i = bas; i <= son; i++) {
      const x = v(i);
      if (na(x)) { if (kirik) onceki = null; continue; }
      const px = X(i), py = Y(x), c = rk(i);
      if (onceki && c) {
        if (alan) { ctx.fillStyle = renk.saydam(c, 0.25); ctx.beginPath(); ctx.moveTo(onceki.x, taban); ctx.lineTo(onceki.x, onceki.y); if (adim) ctx.lineTo(px, onceki.y); ctx.lineTo(px, py); ctx.lineTo(px, taban); ctx.closePath(); ctx.fill(); }
        cizgiAyarla(c, kal, s.cizgiStil || p.cizgiStil); ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(onceki.x, onceki.y); if (adim) ctx.lineTo(px, onceki.y); ctx.lineTo(px, py); ctx.stroke();
      }
      onceki = { x: px, y: py };
    }
    ctx.setLineDash([]);
  }

  // Mum renkleri (barcolor) — yalnızca ana panelde
  if (K.mumRenkleri.length && TANIMLAR[orn.id]?.panel !== "alt") {
    const r0 = K.mumRenkleri.at(-1);
    for (let i = ilk; i <= Math.min(n - 1, sonG); i++) {
      const c = rengiCoz(r0, i); if (!c) continue;
      const px = X(i), o = Y(m.open[i]), cl = Y(m.close[i]), hi = Y(m.high[i]), lo = Y(m.low[i]), gen = Math.max(1, bs.gapBar);
      ctx.fillStyle = c; ctx.fillRect(Math.round(px) - 0.5, hi, 1, lo - hi); ctx.fillRect(Math.round(px - gen / 2), Math.min(o, cl), gen, Math.max(1, Math.abs(cl - o)));
    }
  }

  // Şekiller (plotshape / plotchar / plotarrow)
  const BOYUT = { kucuk: 5, normal: 8, buyuk: 12, cokBuyuk: 16 };
  for (const sk of K.sekiller) {
    const s = stil[sk.ad] || {}; if (s.gizli) continue;
    const boy = BOYUT[sk.boyut] || +sk.boyut || 8, kayma = sk.kayma || 0;
    for (let i = ilk; i <= Math.min(n - 1 + kayma, sonG); i++) {
      const j = i - kayma, k = deger(sk.kosul, j);
      if (sk.konum === "fiyat" ? (k == null || k === false || Number.isNaN(k)) : (!k || Number.isNaN(k))) continue;  // fiyat konumunda 0 geçerli (R15)
      const c = s.renk || rengiCoz(sk.renk, j); if (!c) continue;
      const px = X(i);
      let py;
      if (sk.sekil === "okSeri") { // plotarrow
        const yuk = k > 0, uzunluk = Math.min(60, 10 + Math.abs(k) * 0), y0 = yuk ? Y(m.low[j]) + 4 : Y(m.high[j]) - 4;
        ctx.fillStyle = c; ctx.beginPath(); const yon = yuk ? 1 : -1;
        ctx.moveTo(px, y0); ctx.lineTo(px - 5, y0 + yon * 7); ctx.lineTo(px - 2, y0 + yon * 7); ctx.lineTo(px - 2, y0 + yon * (uzunluk)); ctx.lineTo(px + 2, y0 + yon * uzunluk); ctx.lineTo(px + 2, y0 + yon * 7); ctx.lineTo(px + 5, y0 + yon * 7); ctx.closePath(); ctx.fill();
        continue;
      }
      const konum = sk.konum, bosluk = 4 + boy;
      if (konum === "ust") py = Y(m.high[j]) - bosluk; else if (konum === "alt") py = Y(m.low[j]) + bosluk;
      else if (konum === "grafikUstu") py = bosluk; else if (konum === "grafikAlti") py = bounding.height - bosluk;
      else py = Y(sk.fiyat != null ? deger(sk.fiyat, j) : (typeof k === "number" ? k : m.close[j]));
      if (na(py)) continue;
      sekilCiz(ctx, sk.karakter ? "karakter" : sk.sekil, px, py, boy, c, sk.karakter);
      if (sk.yazi) { ctx.fillStyle = s.yaziRenk || sk.yaziRenk || c; ctx.font = `${sk.yaziBoyut || 11}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = konum === "alt" || konum === "grafikAlti" ? "top" : "bottom"; ctx.fillText(rengiCoz(sk.yazi, j) ?? sk.yazi, px, konum === "alt" || konum === "grafikAlti" ? py + boy + 2 : py - boy - 2); }
    }
  }

  // Çizgi nesneleri (line.new)
  for (const l of K.cizgiNesneleri) {
    let x1 = X(nokta(l.x1, l.z1)), x2 = X(nokta(l.x2, l.z2)), y1 = Y(l.y1), y2 = Y(l.y2);
    if ([x1, x2, y1, y2].some(na)) continue;
    const dx = x2 - x1, dy = y2 - y1, U = 1e5;
    if (l.uzat === "sag" || l.uzat === "ikisi") { const k = dx === 0 ? 0 : U / Math.abs(dx); x2 += dx * k; y2 += dy * k; }
    if (l.uzat === "sol" || l.uzat === "ikisi") { const k = dx === 0 ? 0 : U / Math.abs(dx); x1 -= dx * k; y1 -= dy * k; }
    cizgiAyarla(l.renk, l.kalinlik, l.cizgiStil); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.setLineDash([]);

  // Kutular (box.new)
  for (const b of K.kutular) {
    const x1 = X(nokta(b.sol, b.zSol)), x2 = b.sagUzat ? bounding.width : X(nokta(b.sag, b.zSag)), y1 = Y(b.ust), y2 = Y(b.alt);
    if ([x1, x2, y1, y2].some(na)) continue;
    const xa = Math.min(x1, x2), ya = Math.min(y1, y2), w = Math.abs(x2 - x1), hh = Math.abs(y2 - y1);
    if (b.dolgu) { ctx.fillStyle = b.dolgu; ctx.fillRect(xa, ya, w, hh); }
    if (b.renk && b.kalinlik) { cizgiAyarla(b.renk, b.kalinlik, b.cizgiStil); ctx.strokeRect(xa, ya, w, hh); ctx.setLineDash([]); }
    if (b.yazi) { ctx.fillStyle = b.yaziRenk; ctx.font = `${b.yaziBoyut}px sans-serif`; const hz = b.yaziHiza || "orta"; ctx.textAlign = hz === "sol" ? "left" : hz === "sag" ? "right" : "center"; ctx.textBaseline = "middle"; ctx.fillText(b.yazi, hz === "sol" ? xa + 4 : hz === "sag" ? xa + w - 4 : xa + w / 2, ya + hh / 2); }
  }

  // Çoklu çizgiler (polyline.new)
  for (const pl of K.cokluCizgiler) {
    const pts = pl.noktalar.map(p => ({ x: X(nokta(p.i, p.zaman)), y: Y(p.fiyat) })).filter(p => !na(p.x) && !na(p.y));
    if (pts.length < 2) continue;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y); if (pl.kapali) ctx.closePath();
    if (pl.dolgu) { ctx.fillStyle = pl.dolgu; ctx.fill(); }
    cizgiAyarla(pl.renk, pl.kalinlik, pl.cizgiStil); ctx.stroke(); ctx.setLineDash([]);
  }

  // Etiketler (label.new)
  for (const e of K.etiketler) {
    const i = nokta(e.i, e.zaman); if (na(i)) continue;
    const px = X(i);
    let py = e.fiyat != null ? Y(e.fiyat) : e.konum === "alt" ? Y(m.low[Math.min(n - 1, i)]) : Y(m.high[Math.min(n - 1, i)]);
    if (na(px) || na(py)) continue;
    etiketCiz(ctx, px, py, e);
  }

  // Tablolar (table.new)
  for (const tb of K.tablolar) tabloCiz(ctx, tb, bounding);

  // Serbest çizim
  const yardimci = { x: X, xZaman: t => X(zamandanI(t)), y: yIcin, fiyat: py => yAxis.convertFromPixel(py), i: px => Math.round(xAxis.convertFromPixel(px)), genislik: bounding.width, yukseklik: bounding.height, cubuk: bs, gorunur: { bas: Math.max(0, r.from), son: Math.min(n - 1, r.to - 1) }, mum: m, renk };
  for (const f of K.serbestler) { ctx.save(); try { f(ctx, yardimci); } catch (e) { orn.hata = "serbest(): " + e.message; } ctx.restore(); }
  ctx.restore();
}

function sekilCiz(ctx, tur, x, y, r, c, karakter) {
  ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath();
  switch (tur) {
    case "karakter": ctx.font = `${r * 2}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(karakter, x, y); return;
    case "ucgenYukari": ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); break;
    case "ucgenAsagi": ctx.moveTo(x, y + r); ctx.lineTo(x + r, y - r * 0.8); ctx.lineTo(x - r, y - r * 0.8); break;
    case "kare": ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6); break;
    case "elmas": ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); break;
    case "carpi": ctx.moveTo(x - r * 0.7, y - r * 0.7); ctx.lineTo(x + r * 0.7, y + r * 0.7); ctx.moveTo(x + r * 0.7, y - r * 0.7); ctx.lineTo(x - r * 0.7, y + r * 0.7); ctx.stroke(); return;
    case "arti": ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke(); return;
    case "bayrak": ctx.moveTo(x - r * 0.6, y + r); ctx.lineTo(x - r * 0.6, y - r); ctx.lineTo(x + r, y - r * 0.5); ctx.lineTo(x - r * 0.6, y); ctx.stroke(); ctx.fill(); return;
    case "okYukari": ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x + r * 0.35, y); ctx.lineTo(x + r * 0.35, y + r); ctx.lineTo(x - r * 0.35, y + r); ctx.lineTo(x - r * 0.35, y); ctx.lineTo(x - r, y); break;
    case "okAsagi": ctx.moveTo(x, y + r); ctx.lineTo(x + r, y); ctx.lineTo(x + r * 0.35, y); ctx.lineTo(x + r * 0.35, y - r); ctx.lineTo(x - r * 0.35, y - r); ctx.lineTo(x - r * 0.35, y); ctx.lineTo(x - r, y); break;
    case "etiketYukari": ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.6, y - r * 0.3); ctx.lineTo(x + r, y - r * 0.3); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.lineTo(x - r, y - r * 0.3); ctx.lineTo(x - r * 0.6, y - r * 0.3); break;
    case "etiketAsagi": ctx.moveTo(x, y + r); ctx.lineTo(x + r * 0.6, y + r * 0.3); ctx.lineTo(x + r, y + r * 0.3); ctx.lineTo(x + r, y - r); ctx.lineTo(x - r, y - r); ctx.lineTo(x - r, y + r * 0.3); ctx.lineTo(x - r * 0.6, y + r * 0.3); break;
    default: ctx.arc(x, y, r * 0.75, 0, 7);
  }
  ctx.closePath(); ctx.fill();
}

function etiketCiz(ctx, x, y, e) {
  const satirlar = String(e.yazi ?? "").split("\n"), boy = e.boyut || 12;
  ctx.font = `${e.kalin ? "bold " : ""}${boy}px -apple-system, 'Trebuchet MS', sans-serif`;
  const w = Math.max(...satirlar.map(s => ctx.measureText(s).width)) + 12, h = satirlar.length * (boy + 3) + 7, ok = 6;
  let bx = x - w / 2, by = y - h - ok;
  if (e.stil === "yukari") by = y + ok; else if (e.stil === "sol") { bx = x + ok; by = y - h / 2; } else if (e.stil === "sag") { bx = x - w - ok; by = y - h / 2; } else if (e.stil === "yok" || e.stil === "orta") { by = y - h / 2; }
  if (e.renk && e.stil !== "yok") {
    ctx.fillStyle = e.renk; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, w, h, 3); else ctx.rect(bx, by, w, h);
    ctx.fill();
    ctx.beginPath();
    if (e.stil === "asagi") { ctx.moveTo(x - ok, by + h); ctx.lineTo(x + ok, by + h); ctx.lineTo(x, y); }
    else if (e.stil === "yukari") { ctx.moveTo(x - ok, by); ctx.lineTo(x + ok, by); ctx.lineTo(x, y); }
    else if (e.stil === "sol") { ctx.moveTo(bx, y - ok); ctx.lineTo(bx, y + ok); ctx.lineTo(x, y); }
    else if (e.stil === "sag") { ctx.moveTo(bx + w, y - ok); ctx.lineTo(bx + w, y + ok); ctx.lineTo(x, y); }
    ctx.fill();
  }
  ctx.fillStyle = e.yaziRenk; ctx.textAlign = "center"; ctx.textBaseline = "top";
  satirlar.forEach((s, i) => ctx.fillText(s, bx + w / 2, by + 4 + i * (boy + 3)));
}

function tabloCiz(ctx, tb, bounding) {
  const satirlar = tb.hucreler; if (!satirlar.length) return;
  const boy = tb.yaziBoyut, pad = 6;
  ctx.font = `${boy}px -apple-system, 'Trebuchet MS', sans-serif`;
  const sutunSay = Math.max(...satirlar.map(s => s.length));
  const hucre = (r, c) => { const x = satirlar[r]?.[c]; return x == null ? { yazi: "" } : typeof x === "object" ? x : { yazi: String(x) }; };
  const genislik = Array.from({ length: sutunSay }, (_, c) => Math.max(...satirlar.map((_, r) => ctx.measureText(String(hucre(r, c).yazi)).width)) + pad * 2);
  const yuk = boy + pad * 1.4, W = genislik.reduce((a, b) => a + b, 0), Hh = yuk * satirlar.length;
  const k = tb.konum, x0 = k.includes("sol") ? 8 : k.includes("sag") ? bounding.width - W - 8 : (bounding.width - W) / 2;
  const y0 = k.includes("Ust") ? 8 : k.includes("Alt") ? bounding.height - Hh - 8 : (bounding.height - Hh) / 2;
  ctx.fillStyle = tb.arka; ctx.fillRect(x0, y0, W, Hh);
  let y = y0;
  satirlar.forEach((_, r) => {
    let x = x0;
    for (let c = 0; c < sutunSay; c++) {
      const hc = hucre(r, c);
      if (hc.arka) { ctx.fillStyle = hc.arka; ctx.fillRect(x, y, genislik[c], yuk); }
      ctx.fillStyle = hc.renk || tb.yaziRenk; ctx.textBaseline = "middle"; ctx.textAlign = hc.hiza === "sol" ? "left" : hc.hiza === "sag" ? "right" : "center";
      ctx.fillText(String(hc.yazi), hc.hiza === "sol" ? x + pad : hc.hiza === "sag" ? x + genislik[c] - pad : x + genislik[c] / 2, y + yuk / 2);
      x += genislik[c];
    }
    y += yuk;
  });
  if (tb.kenar) { ctx.strokeStyle = tb.kenar; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, W, Hh); }
}

// ---------- Dosyalardan yükleme ----------
export async function dosyalariYukle(bildir) {
  const liste = await (await fetch("/api/gostergeler")).json();
  const hatalar = [];
  await Promise.all(liste.map(async f => {
    try { await dosyaYukle(f.yol, f.degisim); } catch (e) { hatalar.push({ yol: f.yol, hata: e.message || String(e) }); }
  }));
  if (hatalar.length && bildir) bildir(hatalar);
  return hatalar;
}
export function yoldanId(yol) { const t = yol.replace(/\.js$/, ""); return t.startsWith("hazir/") ? t.slice(6) : t; }
export async function dosyaYukle(yol, surum = Date.now()) {
  if (yol.endsWith(".pine")) {
    // Pine Script: köprü üzerinden (PineTS, ayrı iş parçacığında)
    const r = await fetch("/api/gosterge?yol=" + encodeURIComponent(yol)); if (!r.ok) throw new Error("dosya okunamadı");
    const { pineTanimi } = await import("./pine_kopru.js");
    const t = await pineTanimi(yol, await r.text());
    tanimKaydet(yoldanId(yol), t, yol);
    return yoldanId(yol);
  }
  const mod = await import(`/gostergeler/${yol}?v=${surum}`);
  const t = mod.default, hata = tanimGecerliMi(t);
  if (hata) throw new Error(hata);
  tanimKaydet(yoldanId(yol), t, yol);
  return yoldanId(yol);
}
