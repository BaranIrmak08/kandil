// Pine Script çalıştırıcısı (Web Worker). PineTS (LuxAlgo, AGPL-3.0) ile Pine kodunu grafiği dondurmadan hesaplar.
// Ana grafik mumları ana iş parçacığından gelir; request.security için diğer veriler sunucudan çekilir.
import { PineTS, Indicator, BaseProvider } from "/kutuphane/pinets/pinets.min.browser.es.js";

const MS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, M: 2592e6 };
// Pine zaman dilimi ("15", "60", "D", "2W", "30S") -> sunucu kodu ("15m", "1h", "1d", "2w", "30s")
function pineDenBize(tf) {
  const m = String(tf || "").toUpperCase().match(/^(\d*)([SDWM]?)$/); if (!m) return null;
  const n = m[1] ? +m[1] : 1, b = m[2];
  return b === "S" ? n + "s" : b === "D" ? n + "d" : b === "W" ? n + "w" : b === "M" ? n + "M" : n % 60 === 0 ? n / 60 + "h" : n + "m";
}
const tfMs = k => +k.slice(0, -1) * MS[k.slice(-1)];
// Dış çubuğun bitişi: sonraki çubuğun açılışı biliniyorsa o. Yoksa takvimle: ay sabit 30 gün değil (31 günlük ayda son gün
// tam ay görünüyordu, R3) ve MT5 aylık mumu önceki ayın son günü 21:00/22:00 UTC'de açılır (P3-ek). Ay ve haftada yaz saati
// ve kurum saati farkına karşı 3 saat pay: çubuk erken "kapandı" sayılıp geleceği göstermesin.
function cubukBitis(t, kod, sonraki) {
  if (sonraki != null) return sonraki;
  const b = kod.slice(-1), n = parseInt(kod) || 1;
  if (b === "M") { const d = new Date(t + 3 * 864e5), bas = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) + (t - bas) + 3 * 36e5; }
  if (b === "w") return t + n * MS.w + 36e5;
  return t + tfMs(kod);
}
const sembolAdi = t => String(t || "").replace(/^[^:]*:/, "").trim();
const cevrilmis = new Map(); // kod -> transpiledFn (aynı kodu tekrar tekrar çevirmemek için)

class Kaynak extends BaseProvider {
  constructor(ana, bilgi) { super({ requiresApiKey: false, providerName: "Kandil" }); this.ana = ana; this.bilgi = bilgi; }
  getSupportedTimeframes() { return new Set(["1S", "1", "3", "5", "15", "30", "60", "120", "240", "360", "480", "720", "D", "W", "M"]); }
  async _getMarketDataNative(ticker, tf, limit, sDate, eDate) {
    const kod = pineDenBize(tf), ad = sembolAdi(ticker);
    // Grafiğin kendisi: ana iş parçacığının verdiği mumlar (grafikle birebir aynı çubuklar)
    if (ad === this.ana.sembol && kod === this.ana.tf) return this.ana.mumlar.filter(x => (!sDate || x.openTime >= sDate) && (!eDate || x.openTime <= eDate));
    const ms = tfMs(kod), sinir = this.ana.sinir;
    // Tekrar oynatma: tekrar noktasından sonrası yok (gösterge geleceği göremez)
    if (sinir && (!eDate || eDate >= sinir)) eDate = sinir - 1;
    let n = limit || 1000;
    if (sDate) n = Math.ceil(((eDate || Date.now()) - sDate) / ms) + 2;
    n = Math.max(1, Math.min(5000, n));
    let v = await this.getir(ad, kod, n, eDate ? Math.floor(eDate / 1000) + 1 : null);
    if (sinir) v = v.filter(x => x.t < sinir);  // sınırda açılan çubuk tamamen gelecektir
    if (sinir && v.length && cubukBitis(v.at(-1).t, kod, null) > sinir) {
      // Tekrar noktasında oluşmakta olan çubuk: kaynaktaki tamamlanmış hâli geleceği içerir, o ana kadarki mumlardan kur.
      // Aynı sembolde grafiğin kendi çubukları (hepsi sınırdan önce kapanmış); başka sembolde sınırdan önce KAPANMIŞ
      // 1 saatlik ve 1 dakikalık mumlar (grafik zaman dilimindeki dış mum sınırı aşabiliyordu, R2)
      const son = v.at(-1);
      let kucuk;
      if (ad === this.ana.sembol) {
        kucuk = this.ana.mumlar.filter(x => x.openTime >= son.t && x.openTime < sinir).map(x => ({ t: x.openTime, o: x.open, h: x.high, l: x.low, c: x.close, v: x.volume }));
      } else {
        const al = async (k, a, b) => b > a ? (await this.getir(ad, k, Math.ceil((b - a) / tfMs(k)) + 2, Math.floor((b - 1) / 1000))).filter(x => x.t >= a && x.t + tfMs(k) <= b) : [];
        const saatler = await al("1h", son.t, sinir);
        kucuk = saatler.length ? [...await al("1m", son.t, saatler[0].t), ...saatler, ...await al("1m", saatler.at(-1).t + 36e5, sinir)] : await al("1m", son.t, sinir);
        kucuk.sort((x, y) => x.t - y.t);
      }
      v = v.slice(0, -1);
      if (kucuk.length) v.push({ t: son.t, o: kucuk[0].o, h: Math.max(...kucuk.map(x => x.h)), l: Math.min(...kucuk.map(x => x.l)), c: kucuk.at(-1).c, v: kucuk.reduce((a, x) => a + (x.v || 0), 0) });
    }
    // closeTime: sonraki çubuğun açılışı ya da takvimle (ay 30 gün değil, R3)
    return v.filter(x => !sDate || x.t >= sDate).map((x, i, d) => ({ openTime: x.t, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v, closeTime: Math.min(d[i + 1]?.t ?? Infinity, cubukBitis(x.t, kod, null)), quoteAssetVolume: 0, numberOfTrades: 0, takerBuyBaseAssetVolume: 0, takerBuyQuoteAssetVolume: 0, ignore: 0 }));
  }
  async getir(ad, kod, n, bitis) {
    const q = new URLSearchParams({ s: ad, tf: kod, n }); if (bitis) q.set("bitis", bitis);
    const r = await fetch(`${self.location.origin}/api/mumlar?${q}`), v = await r.json();
    if (!r.ok) throw new Error(`${ad} ${kod}: ${v.hata || "veri alınamadı"}`);
    return v;
  }
  async getSymbolInfo(ticker) {
    const ad = sembolAdi(ticker), b = ad === this.ana.sembol ? this.bilgi : { ad, kaynak: /\.P$/.test(ad) ? "vadeli" : /USDT$|BUSD$|USDC$|BTC$/.test(ad) ? "binance" : "mt5", ondalik: 2, tur: "" };
    const bn = b.kaynak === "binance" || b.kaynak === "vadeli";
    const tur = { kripto: "crypto", forex: "forex", endeks: "index", emtia: "commodity", hisse: "stock" }[b.tur] || (bn ? "crypto" : "cfd");
    const tick = Math.pow(10, -(b.ondalik ?? 2)), taban = ad.match(/^(.*?)(USDT|USDC|BUSD|USD|EUR|JPY|GBP|TRY|BTC)$/);
    return {
      ticker: ad, tickerid: (bn ? "BINANCE:" : "MT5:") + ad, root: ad.replace(/\.P$/, ""), prefix: bn ? "BINANCE" : "MT5", description: b.aciklama || ad, type: tur,
      basecurrency: taban ? taban[1] : ad, currency: taban ? taban[2] : "USD", timezone: bn ? "Etc/UTC" : "America/New_York", session: bn ? "24x7" : "1700-1700",
      mintick: tick, pricescale: Math.round(1 / tick), minmove: 1, pointvalue: 1, main_tickerid: ad, current_contract: "", isin: "", country: "", employees: 0, industry: "", sector: "", shareholders: 0,
      shares_outstanding_float: 0, shares_outstanding_total: 0, expiration_date: 0, volumetype: "base", mincontract: 0, recommendations_buy: 0, recommendations_buy_strong: 0, recommendations_date: 0,
      recommendations_hold: 0, recommendations_sell: 0, recommendations_sell_strong: 0, recommendations_total: 0, target_price_average: 0, target_price_date: 0, target_price_estimates: 0,
      target_price_high: 0, target_price_low: 0, target_price_median: 0,
    };
  }
}

// Döngüsel yapılardan arındırıp gönderilebilir hale getir
function temizle(x) {
  const g = new WeakSet();
  return JSON.parse(JSON.stringify(x, (k, v) => { if (typeof v === "function") return undefined; if (typeof v === "number" && !Number.isFinite(v)) return null; if (v && typeof v === "object") { if (g.has(v)) return undefined; g.add(v); } return v; }));
}
// Yazım hatalarında satır numarasını yakala
function hataBilgisi(e) {
  const mesaj = (e && (e.message || String(e))) || "bilinmeyen hata";
  const m = mesaj.match(/line\s*(\d+)(?:[^\d]+(\d+))?/i) || mesaj.match(/satır\s*(\d+)/i) || mesaj.match(/\((\d+):(\d+)\)/);
  return { mesaj, satir: m ? +m[1] : null, sutun: m && m[2] ? +m[2] : null };
}

self.onmessage = async ({ data: is }) => {
  const { id, tip } = is;
  try {
    if (tip === "tanit") {
      // Göstergenin adı, paneli ve girdileri (kod çalıştırılmadan, yalnızca çevrilerek)
      const ind = new Indicator(is.kod); await ind.prepare();
      const bas = is.kod.match(/\b(indicator|strategy)\s*\(([\s\S]*?)\)\s*(\n|$)/);
      const arg = bas ? bas[2] : "";
      const baslik = (arg.match(/^\s*(?:title\s*=\s*)?["']([^"']+)["']/) || [])[1] || "Pine göstergesi";
      const kisa = (arg.match(/shorttitle\s*=\s*["']([^"']+)["']/) || [])[1] || baslik;
      const overlay = /overlay\s*=\s*true/.test(arg);
      self.postMessage({ id, tamam: true, sonuc: { baslik, kisa, overlay, strateji: bas?.[1] === "strategy", girdiler: temizle(ind.getInputsMeta()) } });
      return;
    }
    if (tip === "calistir") {
      const t0 = performance.now();
      const ana = { sembol: is.sembol.ad, tf: is.tf, mumlar: is.mumlar, sinir: is.sinir || null };
      const p = new PineTS(new Kaynak(ana, is.sembol), (is.sembol.kaynak === "mt5" ? "MT5:" : "BINANCE:") + is.sembol.ad, is.pineTf, is.mumlar.length);
      if (is.saatDilimi) p.setTimezone?.(is.saatDilimi);
      let fn = cevrilmis.get(is.kod), ctx;
      if (fn) ctx = await p.runPretranspiled(fn, is.girdi || {});
      else { ctx = await p.run(new Indicator(is.kod, is.girdi || {})); if (ctx.transpiledFn) { cevrilmis.set(is.kod, ctx.transpiledFn); if (cevrilmis.size > 30) cevrilmis.delete(cevrilmis.keys().next().value); } }
      const sonuc = { plots: temizle(ctx.plots || {}), indicator: temizle(ctx.indicator || {}), alerts: temizle(ctx.alerts || []), uyarilar: temizle(ctx.warnings || []), sure: performance.now() - t0, n: is.mumlar.length };
      self.postMessage({ id, tamam: true, sonuc });
    }
  } catch (e) {
    self.postMessage({ id, tamam: false, hata: hataBilgisi(e) });
  }
};
