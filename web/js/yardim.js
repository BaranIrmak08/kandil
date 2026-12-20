// Ortak yardımcılar: sayı biçimi, zaman dilimleri, ikonlar, kalıcı durum.

// Zaman dilimleri: hazır olanlar + istenen her "n+birim" (45m, 3h, 2d, 15s...) çözülür
const BIRIM = {
  s: { ek: "sn", ad: "saniye", ms: 1e3, tip: "second" }, m: { ek: "d", ad: "dakika", ms: 6e4, tip: "minute" },
  h: { ek: "s", ad: "saat", ms: 36e5, tip: "hour" }, d: { ek: "G", ad: "gün", ms: 864e5, tip: "day" },
  w: { ek: "H", ad: "hafta", ms: 6048e5, tip: "week" }, M: { ek: "A", ad: "ay", ms: 2592e6, tip: "month" },
};
export function tfCoz(kod) {
  const m = /^(\d+)([smhdwM])$/.exec(kod || ""); if (!m) return undefined;
  const n = +m[1], b = BIRIM[m[2]]; if (!n) return undefined;
  return { etiket: n + b.ek, ad: `${n} ${b.ad}`, ms: n * b.ms, periyot: [b.tip, n] };
}
const TEMEL_TF = Object.fromEntries(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "1w", "1M"].map(k => [k, tfCoz(k)]));
export const TF = new Proxy(TEMEL_TF, { get: (t, k) => (typeof k === "string" ? t[k] || tfCoz(k) : t[k]) });
export function tfEkle(kod) { if (tfCoz(kod) && !TEMEL_TF[kod]) TEMEL_TF[kod] = tfCoz(kod); }
export const TF_GRUPLARI = [["Dakika", ["1m", "3m", "5m", "15m", "30m"]], ["Saat", ["1h", "2h", "4h", "6h", "8h", "12h"]], ["Gün", ["1d", "1w", "1M"]]];

export const GRAFIK_TIPLERI = {
  candle_solid: { ad: "Mumlar", ikon: "🕯" },
  candle_stroke: { ad: "İçi boş mumlar", ikon: "▯" },
  ohlc: { ad: "Çubuklar", ikon: "┤" },
  area: { ad: "Alan", ikon: "◿" },
  line: { ad: "Çizgi", ikon: "〰" },
  heikin_ashi: { ad: "Heikin Ashi", ikon: "▥" },
};

export const IKON = {
  BTCUSDT: ["#f7931a", "₿"], ETHUSDT: ["#627eea", "Ξ"], SOLUSDT: ["#9945ff", "◎"], BNBUSDT: ["#f0b90b", "B"],
  XRPUSDT: ["#23292f", "✕"], XAGUSD: ["#9aa0a6", "Ag"], XAUUSD: ["#d4a017", "Au"], NAS100: ["#00a3e0", "100"],
  SP500: ["#c8102e", "500"], US30: ["#1e88e5", "30"], GER40: ["#3f51b5", "40"],
};
export function ikonHtml(ad) {
  const [renk, yazi] = IKON[ad] || IKON[ad.replace(/\.P$/, "")] || ["#2a2e39", ad.slice(0, 2)];
  return `<span class="ikon" style="background:${renk}">${kacis(yazi)}</span>`;
}

// Dışarıdan gelen yazıyı (Pine başlığı, girdi/çizgi adı, alarm mesajı, çizim yazısı, şablon adı) HTML'e koymadan önce kaçır.
export const kacis = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// HTML parçasını düz yazıya çevirir. DOMParser belgesinde betik ve olay işleyicileri çalışmaz, resim de yüklenmez.
export function duzMetin(html) {
  return new DOMParser().parseFromString(String(html ?? "").replace(/<br\s*\/?>/gi, " "), "text/html").body.textContent.replace(/\s+/g, " ").trim();
}

// Kullanıcının yazdığı sayı: "10.000,50", "10000,5", "1,234.5", "0.5". Uygulama Türkçe biçimle gösteriyor (10.000,00);
// yalnızca ilk virgülü noktaya çevirmek "10.000"ı 10 yapıyordu (K6). Çözülemezse null.
// tekNoktaOndalik: tek noktalı "1.250" ondalıktır (miktar ve fiyat kutuları); verilmezse "10.000" binlik sayılır (bakiye).
// <input type="number"> kutusunun değerini buradan geçirme: tarayıcı onu her zaman noktalı ondalık verir (Y2).
export function yerelSayi(yazi, { tekNoktaOndalik = false } = {}) {
  let s = String(yazi ?? "").trim().replace(/[\s\u00a0']/g, "");
  if (!s) return null;
  const v = s.lastIndexOf(","), n = s.lastIndexOf(".");
  if (v >= 0 && n >= 0) s = v > n ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");  // son gelen ondalıktır
  else if (v >= 0) s = (s.match(/,/g).length > 1 ? s.replace(/,/g, "") : s.replace(",", "."));
  else if (n >= 0 && (s.match(/\./g).length > 1 || (!tekNoktaOndalik && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s)))) s = s.replace(/\./g, "");  // "10.000" binlik
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  const x = +s;
  return Number.isFinite(x) ? x : null;
}

// Saat dilimi (IANA) ile yerel tarih-saat kutusu <-> UTC ms. Kutu bilgisayarın saat dilimiyle değil, uygulamada seçili saat
// dilimiyle okunur; yoksa New York seçiliyken yazılan 17:00 İstanbul saati sayılıp emir 8 saat erken iptal oluyordu (K18).
export function tzFarki(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).filter(x => x.type !== "literal").map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
export function yereldenUtc(yazi, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(yazi || ""); if (!m) return NaN;
  const duvar = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = duvar - tzFarki(duvar, tz);
  t = duvar - tzFarki(t, tz);  // yaz saati sınırında ikinci adım
  return t;
}
export function utcdenYerel(ms, tz) {
  const d = new Date(ms + tzFarki(ms, tz)), iki = n => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${iki(d.getUTCMonth() + 1)}-${iki(d.getUTCDate())}T${iki(d.getUTCHours())}:${iki(d.getUTCMinutes())}`;
}

// TradingView Türkçe biçimi: 59.308,49
export function sayi(p, ondalik) {
  if (p == null || isNaN(p)) return "—";
  return Number(p).toLocaleString("tr-TR", { minimumFractionDigits: ondalik, maximumFractionDigits: ondalik });
}
export function isaretli(p, ondalik, sonek = "") {
  if (p == null || isNaN(p)) return "—";
  const isaret = p > 0 ? "+" : p < 0 ? "−" : "";
  return isaret + sayi(Math.abs(p), ondalik) + sonek;
}
// KLineChart'ın verdiği "59308.49" metnini Türkçe biçime çevirir
export function trMetin(v) {
  const s = String(v);
  const m = s.match(/^(-?)(\d+)(?:\.(\d+))?(.*)$/);
  if (!m) return s;
  return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (m[3] !== undefined ? "," + m[3] : "") + m[4];
}

// Kalıcı durum sunucuda veri/durum.json içinde tutulur
let bekleyen = {}, zamanlayici = null;
export const kayit = {
  veri: {},
  async yukle() {
    try { this.veri = await (await fetch("/api/durum")).json(); } catch { this.veri = {}; }
    return this.veri;
  },
  pasif: false, // başka bir pencere etkinken bu pencere kaydetmez (tekpencere.js)
  // Sayfa kapanırken: bekleyen değişiklikler zamanlayıcı beklemeden, sayfa kapansa da giden istekle (keepalive)
  hemenGonder() {
    if (this.pasif || !Object.keys(bekleyen).length) return;
    clearTimeout(zamanlayici);
    const gonder = bekleyen; bekleyen = {};
    try { fetch("/api/durum", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(gonder), keepalive: true }); } catch {}
  },
  yaz(alanlar) {
    if (this.pasif) return;
    Object.assign(this.veri, alanlar); Object.assign(bekleyen, alanlar);
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(() => {
      const gonder = bekleyen; bekleyen = {};
      // Kayıt başarısızsa (sunucu yeniden başlıyor, güncelleme) değişiklikler kaybolmasın: geri koy, sonra yeniden dene (S27)
      const geriKoy = () => { bekleyen = { ...gonder, ...bekleyen }; clearTimeout(zamanlayici); zamanlayici = setTimeout(() => this.yaz({}), 3000); };
      fetch("/api/durum", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(gonder) })
        .then(r => { if (!r.ok) geriKoy(); }).catch(geriKoy);
    }, 400);
  },
};

export function menuAc(dugme, icerik) {
  menuKapat();
  const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
  icerik(m);
  document.body.appendChild(m);
  const r = dugme.getBoundingClientRect();
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + "px";
  m.style.top = r.bottom + 4 + "px";
  disariKapat(m);
  return m;
}
export function menuKapat() { document.getElementById("acik-menu")?.remove(); }
// Menünün dışına tıklanınca yalnızca O menüyü kapat. Menü zaten kapandıysa dinleyici kendini siler
// (eskiden kalan dinleyici, yeni açılan menüyü kapatıyordu).
export function disariKapat(m) {
  const f = ev => {
    if (!m.isConnected) { removeEventListener("mousedown", f, true); return; }
    if (!m.contains(ev.target)) { m.remove(); removeEventListener("mousedown", f, true); }
  };
  setTimeout(() => addEventListener("mousedown", f, true), 0);
}
