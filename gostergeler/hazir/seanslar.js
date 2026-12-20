// Seans kutuları: Asya, Londra, New York (ve isteğe bağlı 4. seans).
// Her seansın saati kendi saat diliminde yazılır (Londra 08:00-17:00 Londra saati gibi); yaz/kış saati kendiliğinden doğru olur.
const BOLGELER = [
  ["Asia/Tokyo", "Tokyo"], ["Asia/Hong_Kong", "Hong Kong"], ["Asia/Singapore", "Singapur"], ["Australia/Sydney", "Sidney"],
  ["Europe/London", "Londra"], ["Europe/Berlin", "Frankfurt"], ["Europe/Istanbul", "İstanbul"],
  ["America/New_York", "New York"], ["America/Chicago", "Chicago"], ["UTC", "UTC"],
];
const STILLER = [["duz", "━ Düz"], ["kesik", "╍ Kesik"], ["noktali", "┅ Noktalı"]];
const KESIK = { duz: [], kesik: [6, 4], noktali: [1.5, 3] };

function seansGirdileri(no, ad, saat, bolge, renk, acik) {
  const grup = `${no}. seans`;
  return {
    [`s${no}`]: girdi.onay(acik, "Göster", { grup }),
    [`s${no}ad`]: girdi.yazi(ad, "Ad", { grup }),
    [`s${no}saat`]: girdi.yazi(saat, "Saat (başlangıç-bitiş)", { grup, ipucu: "Örnek: 08:00-17:00. Gece yarısını geçebilir: 22:00-07:00" }),
    [`s${no}bolge`]: girdi.secim(bolge, BOLGELER, "Saat dilimi", { grup }),
    [`s${no}kenarRenk`]: girdi.renk(renk, "Kenar rengi", { grup }),
    [`s${no}kenarSaydam`]: girdi.sayi(0, "Kenar saydamlığı (%)", { grup, min: 0, max: 100, gizli: true }),
    [`s${no}kalinlik`]: girdi.sayi(1, "Kenar kalınlığı", { grup, min: 0, max: 10, gizli: true }),
    [`s${no}stil`]: girdi.secim("duz", STILLER, "Kenar stili", { grup }),
    [`s${no}dolguRenk`]: girdi.renk(renk, "Dolgu rengi", { grup }),
    [`s${no}dolguSaydam`]: girdi.sayi(88, "Dolgu saydamlığı (%)", { grup, min: 0, max: 100, gizli: true }),
    [`s${no}yaziRenk`]: girdi.renk(renk, "Yazı rengi", { grup }),
  };
}

// Saat dilimi farkı (yerel − UTC, ms); saat başına önbellek (yaz/kış saati geçişleri saat başında olur)
const bicimler = {}, farklar = new Map();
function yerelFark(tz, t) {
  const saat = Math.floor(t / 36e5), anahtar = tz + saat;
  let f = farklar.get(anahtar);
  if (f === undefined) {
    const b = (bicimler[tz] ||= new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }));
    const p = Object.fromEntries(b.formatToParts(new Date(saat * 36e5)).map(x => [x.type, +x.value]));
    f = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - saat * 36e5;
    if (farklar.size > 200000) farklar.clear();
    farklar.set(anahtar, f);
  }
  return f;
}
// "08:00-17:00" -> [480, 1020] (dakika); hatalıysa null
function saatAraligi(yazi) {
  const m = String(yazi || "").replace(/\s/g, "").match(/^(\d{1,2})[:.]?(\d{2})-(\d{1,2})[:.]?(\d{2})$/);
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a < 1440 && b <= 1440 && a !== b ? [a, b] : null;
}

export default {
  ad: "Seans kutuları (Asya, Londra, New York)", kisa: "Seanslar", panel: "ana", kategori: "diger",
  girdiler: {
    ...seansGirdileri(1, "Asya", "09:00-18:00", "Asia/Tokyo", "#AB47BC", true),
    ...seansGirdileri(2, "Londra", "08:00-17:00", "Europe/London", "#2962FF", true),
    ...seansGirdileri(3, "New York", "08:00-17:00", "America/New_York", "#FF9800", true),
    ...seansGirdileri(4, "Seans 4", "00:00-01:00", "UTC", "#26A69A", false),
    yukseklik: girdi.secim("fiyat", [["fiyat", "Seansın yükseği–düşüğü"], ["tam", "Tam yükseklik (şerit)"]], "Kutu yüksekliği", { grup: "Genel" }),
    etiket: girdi.onay(true, "Seans adını yaz", { grup: "Genel" }),
    etiketYer: girdi.secim("ust", [["ust", "Kutunun üstünde"], ["ic", "Kutunun içinde (üstte)"], ["alt", "Kutunun altında"]], "Ad nerede", { grup: "Genel" }),
    yaziBoyut: girdi.sayi(11, "Yazı boyutu", { grup: "Genel", min: 6, max: 30, gizli: true }),
    kalinYazi: girdi.onay(false, "Kalın yazı", { grup: "Genel" }),
    aralik: girdi.onay(false, "Adın yanına yükseklik farkını yaz (fiyat)", { grup: "Genel" }),
    orta: girdi.onay(false, "Orta çizgi (%50)", { grup: "Genel" }),
    acilis: girdi.onay(false, "Açılış fiyatı çizgisi", { grup: "Genel" }),
    uzat: girdi.onay(false, "Yükseği ve düşüğü sonraki aynı seansa kadar uzat", { grup: "Genel" }),
    gun: girdi.sayi(30, "Geriye kaç gün", { grup: "Genel", min: 1, max: 1000, gizli: true }),
    haftaSonu: girdi.onay(true, "Hafta sonlarını atla", { grup: "Genel", ipucu: "Kriptoda hafta sonu seanslarını da görmek istersen kapat" }),
  },
  hesap({ g, mum, ciz, tf, renk, bicim }) {
    if (!mum.n || tf.ms >= 864e5) return; // günlük ve üstünde seans anlamsız
    const baslangic = mum.time[mum.n - 1] - g.gun * 864e5;
    const kutular = [];
    for (let no = 1; no <= 4; no++) {
      if (!g[`s${no}`]) continue;
      const ar = saatAraligi(g[`s${no}saat`]); if (!ar) continue;
      const [bas, bit] = ar, tz = g[`s${no}bolge`], gece = bas > bit;
      const stil = {
        no, ad: g[`s${no}ad`],
        kenar: renk.saydam(g[`s${no}kenarRenk`], 1 - g[`s${no}kenarSaydam`] / 100), kalinlik: g[`s${no}kalinlik`], cizgi: KESIK[g[`s${no}stil`]] || [],
        dolgu: renk.saydam(g[`s${no}dolguRenk`], 1 - g[`s${no}dolguSaydam`] / 100), yazi: g[`s${no}yaziRenk`],
      };
      let acik = null;
      for (let i = 0; i < mum.n; i++) {
        const t = mum.time[i]; if (t < baslangic) continue;
        const yerel = t + yerelFark(tz, t), dk = Math.floor(yerel / 6e4) % 1440, gun = Math.floor(yerel / 864e5);
        const icinde = gece ? dk >= bas || dk < bit : dk >= bas && dk < bit;
        if (!icinde) { acik = null; continue; }
        const kimlik = gece && dk < bit ? gun - 1 : gun; // gece yarısını geçen seans başladığı güne sayılır
        const haftaGunu = ((((gece ? kimlik + 1 : kimlik) + 4) % 7) + 7) % 7; // 0 = pazar; gece seansında bitiş günü sayılır (R24)
        if (g.haftaSonu && (haftaGunu === 0 || haftaGunu === 6)) { acik = null; continue; }
        if (!acik || acik.kimlik !== kimlik) { acik = { ...stil, kimlik, sol: i, sag: i, H: mum.high[i], L: mum.low[i], O: mum.open[i] }; kutular.push(acik); }
        else { acik.sag = i; acik.H = Math.max(acik.H, mum.high[i]); acik.L = Math.min(acik.L, mum.low[i]); }
      }
    }
    // Uzatma için: aynı seansın bir sonraki kutusu
    for (const k of kutular) k.sonraki = kutular.find(x => x.no === k.no && x.sol > k.sag)?.sol;

    ciz.serbest((ctx, y) => {
      const adim = Math.abs(y.x(1) - y.x(0)) || y.cubuk.bar || 6, yarim = adim / 2;
      const tam = g.yukseklik === "tam";
      ctx.font = `${g.kalinYazi ? "bold " : ""}${g.yaziBoyut}px sans-serif`;
      for (const k of kutular) {
        if (k.sag < y.gorunur.bas - 1 || k.sol > y.gorunur.son + 1) { if (!(g.uzat && k.sonraki != null && k.sonraki >= y.gorunur.bas && k.sag < y.gorunur.son)) continue; }
        const x1 = y.x(k.sol) - yarim, x2 = y.x(k.sag) + yarim;
        const y1 = tam ? 0 : y.y(k.H), y2 = tam ? y.yukseklik : y.y(k.L);
        if (![x1, x2, y1, y2].every(Number.isFinite)) continue;
        if (k.dolgu) { ctx.fillStyle = k.dolgu; ctx.fillRect(x1, y1, x2 - x1, y2 - y1); }
        if (k.kalinlik > 0) { ctx.strokeStyle = k.kenar; ctx.lineWidth = k.kalinlik; ctx.setLineDash(k.cizgi); ctx.strokeRect(x1, y1, x2 - x1, y2 - y1); }
        ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.strokeStyle = k.kenar;
        if (g.orta) { const yo = y.y((k.H + k.L) / 2); ctx.beginPath(); ctx.moveTo(x1, yo); ctx.lineTo(x2, yo); ctx.stroke(); }
        if (g.acilis) { const ya = y.y(k.O); ctx.beginPath(); ctx.moveTo(x1, ya); ctx.lineTo(x2, ya); ctx.stroke(); }
        if (g.uzat) {
          const xs = k.sonraki != null ? y.x(k.sonraki) - yarim : y.genislik;
          for (const v of [k.H, k.L]) { const yv = y.y(v); ctx.beginPath(); ctx.moveTo(x2, yv); ctx.lineTo(xs, yv); ctx.stroke(); }
        }
        ctx.setLineDash([]);
        if (g.etiket && k.ad) {
          const yazi = g.aralik ? `${k.ad} · ${bicim(k.H - k.L)}` : k.ad;
          ctx.fillStyle = k.yazi; ctx.textAlign = "left";
          const ust = Math.min(y1, y2), alt = Math.max(y1, y2);
          const xy = d => Math.max(2, Math.min(x1 + d, y.genislik - ctx.measureText(yazi).width - 4)); // sağ kenarda kesilmesin
          if (g.etiketYer === "alt") { ctx.textBaseline = "top"; ctx.fillText(yazi, xy(2), (tam ? y.yukseklik - g.yaziBoyut - 4 : alt + 3)); }
          else if (g.etiketYer === "ic" || tam) { ctx.textBaseline = "top"; ctx.fillText(yazi, xy(4), ust + 3); }
          else { ctx.textBaseline = "bottom"; ctx.fillText(yazi, xy(2), ust - 3); }
        }
      }
    });
  },
};
