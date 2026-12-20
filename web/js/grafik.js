// Bir grafik hücresi: KLineChart kurulumu, veri yükleme, canlı mum, gösterge satırı, geri sayım.
import { TF, trMetin, sayi, isaretli, kacis } from "./yardim.js";
import * as veri from "./veri.js";
import { ayarlar } from "./ayarlar.js";

// ab: piyasa emriyle alanların hacmi (taker buy; yalnızca Binance). Satan = volume − ab, delta = 2·ab − volume
const kc = b => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, ...(b.ab != null ? { ab: b.ab } : {}) });
const SAYFA = 1000;

// Heikin Ashi dönüşümü (liste baştan sona)
export function heikinAshi(liste, onceki = null) {
  const out = [];
  let po = onceki?.open, pc = onceki?.close;
  for (const m of liste) {
    const c = (m.open + m.high + m.low + m.close) / 4;
    const o = po == null ? (m.open + m.close) / 2 : (po + pc) / 2;
    out.push({ ...m, open: o, close: c, high: Math.max(m.high, o, c), low: Math.min(m.low, o, c), ham: m });
    po = o; pc = c;
  }
  return out;
}

// Fiyat ölçeği tipleri (KLineChart'ın kendi şablonlarının kopyası; eksen adı sonradan değişmediği için işlevleri veriyoruz)
const log10 = Math.log10, us10 = v => Math.pow(10, v);
const kendisi = v => v;
const OLCEKLER = {
  normal: {
    minSpan: p => us10(-p), valueToRealValue: kendisi, realValueToDisplayValue: kendisi, displayValueToRealValue: kendisi,
    realValueToValue: kendisi, displayValueToText: (v, p) => Number(v).toFixed(p), createRange: ({ defaultRange }) => defaultRange,
  },
  log: {
    minSpan: p => 0.05 * us10(-p),
    valueToRealValue: v => (v < 0 ? -log10(Math.abs(v)) : log10(v)),
    realValueToDisplayValue: v => (v < 0 ? -us10(Math.abs(v)) : us10(v)),
    displayValueToRealValue: v => (v < 0 ? -log10(Math.abs(v)) : log10(v)),
    realValueToValue: v => (v < 0 ? -us10(Math.abs(v)) : us10(v)),
    displayValueToText: (v, p) => Number(v).toFixed(p),
    createRange: ({ defaultRange: { from, to, range } }) => {
      const rf = from < 0 ? -log10(Math.abs(from)) : log10(from), rt = to < 0 ? -log10(Math.abs(to)) : log10(to);
      return { from, to, range, realFrom: rf, realTo: rt, realRange: rt - rf, displayFrom: from, displayTo: to, displayRange: range };
    },
  },
  yuzde: {
    minSpan: () => 0.01,
    displayValueToText: v => Number(v).toFixed(2) + "%",
    valueToRealValue: (v, { range }) => (range.range === 0 ? range.realFrom : ((v - range.from) / range.range) * range.realRange + range.realFrom),
    realValueToDisplayValue: kendisi, displayValueToRealValue: kendisi,
    realValueToValue: (v, { range }) => (range.realRange === 0 ? range.from : ((v - range.realFrom) / range.realRange) * range.range + range.from),
    createRange: ({ chart, defaultRange }) => {
      const m = chart.getDataList()[chart.getVisibleRange().from];
      if (!m) return defaultRange;
      const { from, to, range } = defaultRange, b = m.close;
      const rf = b === 0 ? 0 : ((from - b) / b) * 100, rt = b === 0 ? 0 : ((to - b) / b) * 100;
      return { from, to, range, realFrom: rf, realTo: rt, realRange: rt - rf, displayFrom: rf, displayTo: rt, displayRange: rt - rf };
    },
  },
};

// TradingView Türkçedeki tarih biçimi: eksende "27 Kas", "17:00"; artı imlecinde "Cum 27 Kas '26 17:00"
const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const GUNLER = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const tarihOnbellek = new Map();
function parcalar(tz, ts) {
  let f = tarihOnbellek.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" }); tarihOnbellek.set(tz, f); }
  const p = {}; for (const x of f.formatToParts(new Date(ts))) p[x.type] = x.value;
  return { y: +p.year, a: +p.month - 1, g: +p.day, s: p.hour, d: p.minute, sn: p.second, hg: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}
function trTarih({ dateTimeFormat, timestamp, template, type }) {
  const p = parcalar(dateTimeFormat.resolvedOptions().timeZone, timestamp);
  const saat = `${p.s}:${p.d}`, saniyeli = template.includes("ss") ? `${saat}:${p.sn}` : saat;
  if (type === "xAxis") {
    if (template === "HH:mm" || template === "HH:mm:ss") return template === "HH:mm" ? saat : saniyeli;
    if (template === "YYYY") return String(p.y);
    if (template === "YYYY-MM") return p.a === 0 ? String(p.y) : AYLAR[p.a];
    if (template.includes("HH")) return saat === "00:00" ? `${p.g} ${AYLAR[p.a]}` : `${p.g} ${AYLAR[p.a]} ${saat}`;
    return `${p.g} ${AYLAR[p.a]}${template.includes("YYYY") ? " " + p.y : ""}`;
  }
  const gun = `${GUNLER[p.hg]} ${p.g} ${AYLAR[p.a]} '${String(p.y).slice(2)}`;
  return template.includes("HH") ? `${gun} ${saniyeli}` : gun;
}

let sayac = 0;

export class Grafik {
  constructor(kutu, uyg, durum) {
    this.uyg = uyg; this.no = sayac++;
    this.kutu = kutu;
    kutu.classList.add("hucre");
    kutu.innerHTML = `
      <div class="kc"></div>
      <div class="gosterge">
        <div class="satir1"><span class="baslik"></span><span class="ohlc"></span></div>
        <div class="alsat"><div class="sat"><span>—</span><small>SAT</small></div><div class="makas"></div><div class="al"><span>—</span><small>AL</small></div></div>
        <div class="ind-satirlari"></div>
      </div>
      <div class="pane-gostergeleri"></div>
      <div class="geri-sayim" hidden></div>
      <div class="filigran"></div>
      <div class="hata"><div class="hata-yazi"></div><button>Tekrar dene</button></div>`;
    this.el = kutu.querySelector(".kc");
    this.$ = s => kutu.querySelector(s);
    this.$(".hata button").onclick = () => this.tekrarDene();

    this.s = null; this.tf = durum.tf || "1h"; this.tip = durum.tip || "candle_solid";
    this.son = null; this.canli = null; this.nesil = 0; this.aralik = null; this.imlecUstunde = false; this.hamListe = [];
    this.olcek = { tip: "normal", ters: false, ...(durum.olcek || {}) };  // kopya: grafikler ve yerleşimler aynı nesneyi paylaşmasın (S24)

    this.k = klinecharts.init(this.el, {
      styles: "dark", locale: "en-US",
      timezone: ayarlar.deger("saatDilimi"),
      thousandsSeparator: { sign: ".", format: trMetin },
      decimalFold: { threshold: 99 },
      formatter: { formatDate: trTarih },
      // Mum genişliği en fazla 200 px (KLineChart'ta 50): footprint sayılarının okunabilmesi için yakınlaştırma
      layout: { yAxis: { gap: { top: 0.1, bottom: 0.08 } }, barSpaceLimit: { min: 1, max: 200 } },
    });
    this.stilUygula();
    this.k.setDataLoader({
      getBars: p => this.getBars(p),
      subscribeBar: ({ callback }) => (this.canli = callback),
      unsubscribeBar: () => (this.canli = null),
    });
    this.k.subscribeAction("onCrosshairChange", c => {
      // KLineChart 10.0.4 aboneye yalnızca {x, y, paneId} veriyor; mum ve indeks grafiğin deposundan okunur (S8)
      const ic = this.k.getChartStore?.().getCrosshair?.();
      if (ic && c) c = { ...ic, ...c, kLineData: ic.kLineData ?? c.kLineData, dataIndex: ic.dataIndex ?? c.dataIndex, timestamp: ic.timestamp ?? ic.kLineData?.timestamp ?? c.timestamp };
      this.imlecUstunde = true; this._sonImlec = c; this.gosterge(c?.kLineData, c?.dataIndex);
      if (!this._disImlec) this.uyg.imlecYay?.(this, c);
    });
    this.k.subscribeAction("onScroll", () => { this.uyg.zamanYay?.(this); this.paneEtiketleri(); });
    this.k.subscribeAction("onZoom", () => { this.uyg.zamanYay?.(this); this.paneEtiketleri(); });
    this.el.addEventListener("mouseleave", () => { this.imlecUstunde = false; this.gosterge(); this.uyg.imlecYay?.(this, null); });
    this.kutu.addEventListener("mousedown", () => this.uyg.aktifYap(this), true);
    // Grafiğe sağ tık: çizimin kendi menüsü açılmadıysa grafik menüsünü aç
    this.el.addEventListener("contextmenu", e => {
      e.preventDefault();
      const cz = this.uyg.cizimler;
      if (cz?.cizilen) { cz._sagTik = Date.now(); cz.iptal(); return; } // çizim yarımken sağ tık: menü yok, iptal
      const r = this.el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      setTimeout(() => { if (Date.now() - (this.uyg.cizimler?._sagTik || 0) > 400) this.uyg.grafikMenusu(this, e, x, y); }, 0);
    });
    new ResizeObserver(() => { this.k.resize(); this.paneEtiketleri(); }).observe(this.el);
    setInterval(() => this.geriSayim(), 1000);
  }

  // ---- Görünüm ayarları (Ayarlar penceresinden gelir) ----
  stilUygula() {
    const a = ayarlar.hepsi();
    const k = this.kutu;
    k.style.setProperty("--grafik-zemin", a.arkaplanTip === "gradyan" ? `linear-gradient(${a.arkaplan}, ${a.arkaplan2})` : a.arkaplan);
    const izgara = (acik, renk) => ({ show: acik, color: renk, style: "solid", size: 1 });
    const govde = a.govdeGoster, kenar = a.kenarGoster, fitil = a.fitilGoster;
    const saydam = "rgba(0,0,0,0)";
    this.k.setStyles({
      grid: { show: true, horizontal: izgara(a.yatayIzgara, a.yatayIzgaraRenk), vertical: izgara(a.dikeyIzgara, a.dikeyIzgaraRenk) },
      candle: {
        type: this.tip === "heikin_ashi" ? "candle_solid" : this.tip === "line" ? "area" : this.tip === "candle_stroke" ? "candle_up_stroke" : this.tip,
        bar: {
          compareRule: "current_open",
          upColor: govde ? a.yukariGovde : saydam, downColor: govde ? a.asagiGovde : saydam, noChangeColor: govde ? a.yukariGovde : saydam,
          upBorderColor: kenar ? a.yukariKenar : saydam, downBorderColor: kenar ? a.asagiKenar : saydam, noChangeBorderColor: kenar ? a.yukariKenar : saydam,
          upWickColor: fitil ? a.yukariFitil : saydam, downWickColor: fitil ? a.asagiFitil : saydam, noChangeWickColor: fitil ? a.yukariFitil : saydam,
        },
        area: this.tip === "line"
          ? { lineSize: 2, lineColor: a.cizgiRenk, backgroundColor: "rgba(0,0,0,0)", point: { show: false } }
          : { lineSize: 2, lineColor: a.cizgiRenk, backgroundColor: [{ offset: 0, color: "rgba(41,98,255,0.01)" }, { offset: 1, color: "rgba(41,98,255,0.28)" }], point: { show: false } },
        priceMark: {
          high: { show: a.yuksekDusukGoster }, low: { show: a.yuksekDusukGoster },
          last: { show: a.sonFiyatGoster, upColor: a.yukariGovde, downColor: a.asagiGovde, noChangeColor: "#787b86",
            line: { show: a.sonFiyatCizgisi, style: "dashed", dashedValue: [1, 2], size: 1 },
            text: { show: a.sonFiyatEtiketi, size: a.olcekYaziBoyut, paddingLeft: 4, paddingRight: 4, paddingTop: 3, paddingBottom: 3, borderRadius: 2 } },
        },
        tooltip: { showRule: "none" },
      },
      indicator: {
        lastValueMark: { show: a.gostergeSonDeger, text: { show: a.gostergeSonDeger } },
        tooltip: { showRule: "none" },
      },
      xAxis: { axisLine: { color: a.olcekCizgiRenk }, tickLine: { show: false }, tickText: { color: a.olcekYaziRenk, size: a.olcekYaziBoyut } },
      yAxis: { axisLine: { color: a.olcekCizgiRenk }, tickLine: { show: false }, tickText: { color: a.olcekYaziRenk, size: a.olcekYaziBoyut } },
      separator: { color: a.olcekCizgiRenk, size: 1, fill: true, activeBackgroundColor: "rgba(41,98,255,0.25)" },
      crosshair: {
        show: true,
        horizontal: { show: a.imlecYatay, line: { color: a.imlecRenk, style: a.imlecStil, dashedValue: [5, 4], size: 1 }, text: { backgroundColor: "#363a45", borderColor: "#363a45", color: "#fff", size: a.olcekYaziBoyut } },
        vertical: { show: a.imlecDikey, line: { color: a.imlecRenk, style: a.imlecStil, dashedValue: [5, 4], size: 1 }, text: { backgroundColor: "#363a45", borderColor: "#363a45", color: "#fff", size: a.olcekYaziBoyut } },
      },
    });
    this.k.setPaneOptions({ id: "candle_pane", axis: { gap: { top: a.ustMarj / 100, bottom: a.altMarj / 100 } } });
    if (this._sagBosluk !== a.sagBosluk) { this._sagBosluk = a.sagBosluk; this.k.setOffsetRightDistance(Math.max(0, a.sagBosluk) * (this.k.getBarSpace?.().bar || 8)); }  // (S21)
    this.k.setTimezone(a.saatDilimi);
    this.$(".alsat").style.display = a.alSatGoster ? "" : "none";
    this.$(".gosterge .baslik").style.display = a.baslikGoster ? "" : "none";
    this.$(".gosterge .ohlc").style.display = a.ohlcGoster ? "" : "none";
    this.$(".geri-sayim").dataset.acik = a.geriSayim ? "1" : "";
    this.filigran();
    this.olcekUygula();
    this.uyg.cizimler?.imlecUygula(this);
    this.gosterge();
  }

  filigran() {
    const a = ayarlar.hepsi(), el = this.$(".filigran");
    el.style.display = a.filigran && this.s ? "" : "none";
    el.style.color = a.filigranRenk;
    if (this.s) el.innerHTML = `<b>${kacis(this.s.ad)}, ${TF[this.tf]?.etiket || this.tf}</b><span>${kacis(this.s.aciklama)}</span>`;
  }

  olcekUygula() {
    const sablon = OLCEKLER[this.olcek.tip] || OLCEKLER.normal;
    try { this.k.getYAxes({ paneId: "candle_pane" })[0]?.override({ ...sablon, reverse: !!this.olcek.ters }); } catch (e) { console.warn("ölçek", e); }
    this.k.setPaneOptions({ id: "candle_pane", height: this.k.getSize("candle_pane")?.height || undefined });
    this.k.resize();
  }
  olcekAyarla(alan, deger) { this.olcek[alan] = deger; this.olcekUygula(); this.uyg.kaydet(); }

  // ---- Veri ----
  async getBars({ type, timestamp, symbol, callback }) {
    const benim = this.nesil, tf = this.tf;
    if (this.tekrar) return this.tekrar.getBars({ type, timestamp, callback });
    try {
      if (type === "init") {
        const n = this.aralik ? this.aralikMumSayisi() : SAYFA;
        const v = await veri.mumlar(symbol.ticker, tf, null, n);
        if (benim !== this.nesil) return;
        this.son = v.at(-1) || null;
        this.hamListe = v.map(kc);
        this.hataGoster(null);
        callback(this.donustur(this.hamListe), { forward: v.length > 0, backward: false });
        this.gosterge(); this.uyg.veriGeldi?.(this);
        setTimeout(() => { this.paneEtiketleri(); if (this.aralik) this.araligiUygula(); }, 0);
      } else if (type === "forward") {
        const ilk = this.hamListe[0]?.timestamp ?? Infinity;
        // Yalnızca elimizdeki ilk mumdan önceki mumlar (kaynak geçmişin başını aşınca aynı mumları yeniden verebilir)
        const v = (await veri.mumlar(symbol.ticker, tf, timestamp, SAYFA)).filter(m => m.t < ilk);
        if (benim !== this.nesil) return;
        const eski = v.map(kc);
        this.hamListe = eski.concat(this.hamListe);
        callback(this.tip === "heikin_ashi" ? heikinAshi(this.hamListe).slice(0, eski.length) : eski, { forward: v.length > 0, backward: false });
      } else callback([], false);
    } catch (e) {
      if (benim !== this.nesil) return;
      callback([], type === "forward" ? { forward: true, backward: false } : false);  // geçmişe kaydırmada sonra yeniden denenir (S13)
      if (type === "init") this.hataGoster(`${symbol.ticker} verisi alınamadı. ${e.message || ""}`);
    }
  }

  donustur(liste) { return this.tip === "heikin_ashi" ? heikinAshi(liste) : liste; }

  hataGoster(yazi) {
    const h = this.$(".hata");
    h.style.display = yazi ? "block" : "none";
    if (yazi) this.$(".hata-yazi").textContent = yazi;
  }

  // Sembol / zaman dilimi değişince
  ac(s, tf = this.tf, aralik = null) {
    const sembolDegisti = !this.s || this.s.ad !== s.ad;
    this.nesil++; this.s = s; this.tf = tf; this.aralik = aralik; this.son = null; this.hamListe = [];
    if (this.tekrar) this.tekrar.bitir(true);
    this.k.setSymbol({ ticker: s.ad, pricePrecision: s.ondalik, volumePrecision: s.kaynak === "mt5" ? 0 : 2 });
    const [type, span] = TF[tf].periyot;
    this.k.setPeriod({ type, span });
    this.alsat(); this.filigran(); this.gosterge();
    this.uyg.cizimler?.sembolDegisti(this, sembolDegisti);
    this.uyg.kaydet();
  }

  tekrarDene() { this.nesil++; this.hataGoster(null); this.k.resetData(); }
  yenidenYukle() { this.nesil++; this.son = null; this.k.resetData(); }

  tipAyarla(t) { this.tip = t; this.stilUygula(); this.yenidenYukle(); this.uyg.kaydet(); }

  // ---- Alt çubuktaki aralık düğmeleri (1G, 5G, 1A ...) ----
  aralikBaslangic(sonT) {
    const a = this.aralik;
    if (a.ad === "tumu") return -Infinity;
    if (a.ad === "ytd") return new Date(new Date(sonT).getFullYear(), 0, 1).getTime();
    return sonT - a.ms;
  }
  aralikMumSayisi() {
    const a = this.aralik;
    if (a.ad === "tumu") return 5000;
    const ms = a.ad === "ytd" ? Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime() : a.ms;
    return Math.min(5000, Math.ceil(ms / TF[this.tf].ms) + 50);
  }
  araligiUygula() {
    const liste = this.k.getDataList(); if (!liste.length) return;
    const bas = this.aralikBaslangic(liste.at(-1).timestamp);
    const adet = liste.filter(x => x.timestamp >= bas).length;
    const gen = (this.k.getSize("candle_pane", "main")?.width || this.el.clientWidth - 70) - 40;
    this.k.setBarSpace(Math.max(1, gen / Math.max(adet, 1)));
    this.k.scrollToRealTime();
    this.aralik = null;
  }

  // ---- Canlı fiyat ----
  fiyat(m) {
    if (!this.s || m.s !== this.s.ad) return;
    if ((m.b != null || m.a != null) && !this.tekrar) this.alsat(m.b, m.a);
    if (this.tekrar || !this.son || m.p == null || m.t == null) return;
    const adim = TF[this.tf].ms, son = this.son, p = m.p, hacim = m.q || 0;
    // Son mumdan en az bir gün sonra gelen ilk fiyat (hafta sonu, uzun kopukluk): mumlar sunucudan yeniden alınır; MT5'te
    // yaz saati değişen haftanın H2–D1 mum başlangıcı da sunucudan doğru gelir (S14). Uyku ve bağlantı kopması ana.js'te (S5)
    if (!this.tf.endsWith("M") && m.t - (son.t + adim) >= 864e5) { this.yenidenYukle(); return; }
    const yeniMum = !this.tf.endsWith("M") && m.t >= son.t + adim;  // ay çubukları takvimle: canlıda yeni ay sunucudan gelir (L7)
    const alim = m.qa, abVar = son.ab != null || alim != null;
    this.son = yeniMum
      ? { t: son.t + Math.floor((m.t - son.t) / adim) * adim, o: p, h: p, l: p, c: p, v: hacim, ...(abVar ? { ab: alim || 0 } : {}) }
      : { ...son, h: Math.max(son.h, p), l: Math.min(son.l, p), c: p, v: son.v + hacim, ...(abVar ? { ab: (son.ab || 0) + (alim || 0) } : {}) };
    const yeni = kc(this.son);
    if (yeniMum) this.hamListe.push(yeni); else this.hamListe[this.hamListe.length - 1] = yeni;
    let gonder = yeni;
    if (this.tip === "heikin_ashi") { const n = this.hamListe.length; gonder = heikinAshi([yeni], n > 1 ? heikinAshi(this.hamListe.slice(Math.max(0, n - 300), n - 1)).at(-1) : null)[0]; }
    this.canli && this.canli(gonder);
    if (!this.imlecUstunde) this.gosterge();
    this.uyg.alarmlar?.fiyatDegisti?.(this, m);
  }

  alsat(b, a) {
    const s = this.s; if (!s) return;
    const bilgi = this.uyg.bilgi[s.ad] || s;
    const bb = b ?? bilgi.b, aa = a ?? bilgi.a;
    const f = x => sayi(x, s.ondalik);
    this.$(".alsat .sat span").textContent = f(bb);
    this.$(".alsat .al span").textContent = f(aa);
    this.$(".alsat .makas").textContent = bb != null && aa != null ? sayi(aa - bb, s.ondalik) : "";
  }

  geriSayim() {
    const el = this.$(".geri-sayim");
    if (!el.dataset.acik || !this.son || !this.s || this.tekrar || this.tf === "1M") { el.hidden = true; return; }
    const kalan = this.son.t + TF[this.tf].ms - Date.now();
    const acik = this.uyg.acikMi?.(this.s.ad) ?? true;
    if (kalan <= 0 || !acik) { el.hidden = true; return; }
    const sn = Math.floor(kalan / 1000), g = Math.floor(sn / 86400), s = Math.floor(sn % 86400 / 3600), d = Math.floor(sn % 3600 / 60), x = sn % 60;
    const iki = n => String(n).padStart(2, "0");
    el.textContent = g ? `${g}g ${iki(s)}:${iki(d)}` : s ? `${iki(s)}:${iki(d)}:${iki(x)}` : `${iki(d)}:${iki(x)}`;
    const son = this.k.getDataList().at(-1); if (!son) { el.hidden = true; return; }
    const y = this.k.convertToPixel({ value: son.close }, { paneId: "candle_pane" })?.y;
    const yer = this.k.getSize("candle_pane", "main");
    if (y == null || !yer || y < 0 || y > yer.height) { el.hidden = true; return; }
    el.hidden = false;
    el.style.top = (yer.top + y + 11) + "px";
    el.style.left = (yer.left + yer.width) + "px";
    el.style.background = son.close >= son.open ? ayarlar.deger("yukariGovde") : ayarlar.deger("asagiGovde");
  }

  // Sol üstteki "Bitcoin / TetherUS · 1s · Binance  A Y D K  değişim"
  gosterge(mum, indeks) {
    if (!this.s) return;
    const liste = this.k.getDataList();
    if (!mum) { mum = liste.at(-1); indeks = liste.length - 1; }
    const kaynak = { binance: "Binance", vadeli: "Binance Vadeli" }[this.s.kaynak] || "MT5";
    const acik = this.uyg.acikMi?.(this.s.ad) ?? true;
    const tekrar = this.tekrar ? ' · <span style="color:#f7a600">Tekrar oynatma</span>' : "";
    this.$(".gosterge .baslik").innerHTML = `${kacis(this.s.ad)} · ${TF[this.tf]?.etiket || this.tf} · ${kaynak}${tekrar}<span class="acik-mi ${acik ? "acik" : "kapali"}" title="${acik ? "Piyasa açık" : "Piyasa kapalı"}"></span>`;
    const o = this.$(".gosterge .ohlc");
    if (mum) {
      const g = mum.ham || mum;
      const f = x => sayi(x, this.s.ondalik);
      const onceki = liste[indeks - 1]?.close ?? mum.open;
      const fark = mum.close - onceki;
      o.className = "ohlc " + (fark >= 0 ? "yukari" : "asagi");
      o.innerHTML = `<span>A<b>${f(mum.open)}</b></span><span>Y<b>${f(mum.high)}</b></span><span>D<b>${f(mum.low)}</b></span><span>K<b>${f(mum.close)}</b></span>` +
        `<span class="fark">${isaretli(fark, this.s.ondalik)} (${isaretli(fark / onceki * 100, 2, "%")})</span>` +
        (ayarlar.deger("hacimGoster") && g.volume != null ? `<span>Hacim <b>${hacimYaz(g.volume)}</b></span>` : "");
    } else o.innerHTML = "";
    this.uyg.gostergeler?.degerleriYaz(this, indeks);
  }

  paneEtiketleri() { this.uyg.gostergeler?.paneEtiketleri(this); }

  durum() {
    return structuredClone({ s: this.s?.ad, tf: this.tf, tip: this.tip, olcek: this.olcek, gostergeler: this.uyg.gostergeler?.durum(this) || [] });  // derin kopya (S24)
  }
}

export function hacimYaz(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return sayi(v / 1e9, 2) + " B";
  if (a >= 1e6) return sayi(v / 1e6, 2) + " M";
  if (a >= 1e3) return sayi(v / 1e3, 2) + " K";
  return sayi(v, a < 10 ? 2 : 0);
}
