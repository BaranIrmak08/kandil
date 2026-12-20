// Uygulamanın ana dosyası: düzen (çoklu grafik), üst/alt çubuklar, izleme listesi, eşitleme.
import { TF, TF_GRUPLARI, GRAFIK_TIPLERI, kayit, menuAc, menuKapat, ikonHtml, sayi, isaretli, tfEkle, disariKapat, kacis, tzFarki } from "./yardim.js";
import * as veri from "./veri.js";
import { Liste } from "./liste.js";
import { Grafik } from "./grafik.js";
import { ayarlar, ayarlarPenceresi } from "./ayarlar.js";
import { CizimYoneticisi } from "./cizim.js";
import { GostergeYoneticisi } from "./gostergeler.js";
import { sembolArama } from "./arama.js";
import { Alarmlar } from "./alarm.js";
import { Tekrar } from "./tekrar.js";
import { Editor } from "./editor.js";
import { bildirim, sor } from "./pencere.js";
import { SanalIslem } from "./sanal.js";
import { sozlesmeDenetle } from "./sozlesme.js";
import { guncellemeDenetle } from "./guncelleme.js";
import { tekPencere } from "./tekpencere.js";

const DUZENLER = {
  "1": { ad: "Tek grafik", sayi: 1, izgara: "1fr / 1fr" },
  "2d": { ad: "2 grafik yan yana", sayi: 2, izgara: "1fr / 1fr 1fr" },
  "2y": { ad: "2 grafik alt alta", sayi: 2, izgara: "1fr 1fr / 1fr" },
  "3a": { ad: "1 büyük + 2 küçük", sayi: 3, izgara: "1fr 1fr / 2fr 1fr", alanlar: ['"a b" "a c"'] },
  "3d": { ad: "3 grafik yan yana", sayi: 3, izgara: "1fr / 1fr 1fr 1fr" },
  "4": { ad: "4 grafik (2×2)", sayi: 4, izgara: "1fr 1fr / 1fr 1fr" },
  "6": { ad: "6 grafik (3×2)", sayi: 6, izgara: "1fr 1fr / 1fr 1fr 1fr" },
  "8": { ad: "8 grafik (4×2)", sayi: 8, izgara: "1fr 1fr / 1fr 1fr 1fr 1fr" },
};
const ARALIKLAR = [
  ["1G", "1 gün", "1m", 864e5], ["5G", "5 gün", "5m", 5 * 864e5], ["1A", "1 ay", "30m", 30 * 864e5], ["3A", "3 ay", "1h", 91 * 864e5],
  ["6A", "6 ay", "2h", 182 * 864e5], ["Bu sene", "Yılbaşından bugüne", "1d", "ytd"], ["1Y", "1 yıl", "1d", 365 * 864e5],
  ["5Y", "5 yıl", "1w", 5 * 365 * 864e5], ["Tümü", "Tüm veri", "1M", "tumu"],
];
const FAVORI_TF = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];

const uyg = {
  bilgi: {}, semboller: [], hucreler: [], aktif: null, duzen: "1",
  esitle: { sembol: false, tf: false, imlec: true, zaman: false, tarih: false },

  async basla() {
    await kayit.yukle();
    // Bozuk ayar dosyası kenara alındıysa kullanıcı bilsin (L6). Yedek yoksa ayarlar sıfırlandığı için kullanım koşulları
    // da yeniden açılır: uyarı onun arkasında kaybolmasın, kabulden sonra gösterilir (O1)
    const dosyaUyarilari = kayit.veri._uyarilar || [];
    delete kayit.veri._uyarilar;
    tekPencere();
    // İlk açılışta kullanım koşulları (kabul edilene kadar programın önünde durur); ardından yeni sürüm var mı
    sozlesmeDenetle().then(() => {
      for (const u of dosyaUyarilari) bildirim("⚠ " + kacis(u), 20000);
      setTimeout(() => guncellemeDenetle(), 2000);
    });
    ayarlar.yukle();
    const ilk = await veri.semboller(), { semboller: liste, mt5, mt5Neden } = ilk;
    this.listeBilgiAl(ilk);
    this.sembolleriAyarla(liste);
    this.mt5Durum(mt5, false, mt5Neden);
    this.esitle = { ...this.esitle, ...(kayit.veri.esitle || {}) };
    // Geçersiz kayıtlı zaman dilimleri (ör. eski sürümün kaydettiği "0m") atılır (S2)
    this.favoriTf = (kayit.veri.favoriTf || FAVORI_TF).filter(k => TF[k]);
    this.ozelTf = (kayit.veri.ozelTf || []).filter(k => TF[k]); this.ozelTf.forEach(tfEkle);

    this.liste = new Liste(document.getElementById("liste"), this.listeSembolleri(), ad => this.sembolSec(ad), this);
    this.cizimler = new CizimYoneticisi(this);
    this.gostergeler = new GostergeYoneticisi(this);
    await this.gostergeler.hazirla();
    this.editor = new Editor(this);
    this.alarmlar = new Alarmlar(this);

    const d = kayit.veri.duzen || {};
    // Grafikteki ya da alarmdaki sembol seçili listede yoksa (liste boş, sembol listeden çıkarılmış) tanımını
    // bilinenlerden al; yoksa grafik listenin ilk sembolüne kayıyor ya da liste boşken açılış çöküyordu (S1)
    const gerekli = [...(d.hucreler || []).map(x => x?.s), ...(kayit.veri.alarmlar || []).map(a => a.sembol)];
    for (const a of gerekli) if (a && !this.bilgi[a] && ilk.tanimlar?.[a]) this.bilgi[a] = { ...ilk.tanimlar[a] };
    this.duzenKur(d.tip || "1", d.hucreler || [{ s: "BTCUSDT", tf: "1h" }]);
    this.aktifYap(this.hucreler[Math.min(d.aktif || 0, this.hucreler.length - 1)]);

    this.ustCubuk(); this.altCubuk(); this.sagCubuk(); this.tutamac(); this.kisayollar();
    this.cizimler.aracCubugu(document.getElementById("araclar"));
    this.sanal = new SanalIslem(this); this.sanal.basla();
    ayarlar.dinle(() => this.hucreler.forEach(h => h.stilUygula()));

    veri.dinle("fiyatlar", m => {
      for (const f of m.veri) {
        this.alarmlar.fiyat(f);  // listede ya da grafikte olmasa da alarmı denetlenir (Q13)
        const b = this.bilgi[f.s]; if (!b) continue;
        Object.assign(b, { p: f.p ?? b.p, b: f.b ?? b.b, a: f.a ?? b.a, t: f.t ?? b.t });
        this.liste.fiyat(f);
        this.hucreler.forEach(h => h.fiyat(f));
      }
      this.baslikYaz();
    });
    veri.dinle("onceki", m => {
      for (const [a, o] of Object.entries(m.veri)) if (this.bilgi[a] && o != null) this.bilgi[a].onceki = o;
      this.liste.onceki(m.veri);
    });
    veri.dinle("kaynak", m => this.mt5Durum(m.mt5, m.baglaniyor, m.mt5Neden));
    veri.dinle("semboller", m => { this.listeBilgiAl(m); this.sembolleriAyarla(m.semboller); this.liste.ciz(this.listeSembolleri()); });
    veri.dinle("baglanti", acik => {
      const el = document.getElementById("baglanti");
      el.textContent = acik ? this.mt5Yazisi() : "○ Bağlantı yok";
      el.className = acik ? (this.mt5 ? "iyi" : "uyari") : "kotu";
      if (acik) this.izlenenleriBildir();
      // Bağlantı geri gelince kopukken kaçan mumlar sunucudan yeniden alınır (S5)
      if (acik && this._baglantiKoptu) this.hucreler.forEach(h => { if (!h.tekrar && h.s) h.yenidenYukle(); });
      this._baglantiKoptu = !acik;
    });
    veri.baglan();
    // Uyku: saat bir anda ileri atladıysa aradaki mumlar eksiktir, grafikler sunucudan yeniden alınır (S5)
    let sonTik = Date.now();
    setInterval(() => { const s = Date.now(); if (s - sonTik > 60e3) this.hucreler.forEach(h => { if (!h.tekrar && h.s) h.yenidenYukle(); }); sonTik = s; this.saat(); }, 1000); this.saat();
    addEventListener("beforeunload", () => { this.kaydet(true); kayit.hemenGonder(); });  // zamanlayıcı kapanışta çalışmıyordu (Q15)
  },

  veriGeldi(h) {
    this.gostergeler.veriYenilendi(h);
    this.alarmlar.cizgileriCiz();
  },

  sembolleriAyarla(liste) {
    for (const s of liste) this.bilgi[s.ad] = { ...(this.bilgi[s.ad] || {}), ...s };
    this.semboller = liste.map(s => s.ad);
  },
  listeBilgiAl(m) {
    if (m.listeler) this.listeBilgi = { listeler: m.listeler, secili: m.secili, bayraklar: m.bayraklar || {}, bayrak_renkleri: m.bayrak_renkleri || [] };
  },
  listeSembolleri() { return this.semboller.map(a => this.bilgi[a]).filter(Boolean); },

  mt5Durum(acik, baglaniyor, neden = null) {
    if (acik && this.mt5 === false) this.hucreler.filter(h => h.s?.kaynak === "mt5" && h.$(".hata")?.style.display === "block").forEach(h => h.tekrarDene());  // (S9)
    this.mt5 = acik; this.mt5Baglaniyor = !acik && !!baglaniyor; this.mt5Neden = acik ? null : neden;
    const el = document.getElementById("baglanti");
    el.title = this.mt5Neden ? "Forex, endeks, emtia ve hisse verisi MetaTrader 5'ten gelir. " + (this.mt5Neden === "paket" ? "MetaTrader5 Python paketi kurulu değil." : this.mt5Neden === "kapali" ? "MT5 kapatıldı; Kandil onu kendiliğinden yeniden açmaz. MT5'i açınca ya da Kandil'i yeniden açınca bağlanır." : "MT5 kurulu değil ya da bir hesapla giriş yapılmamış (ücretsiz demo hesap yeter).") + " Kripto (Binance) MT5 olmadan çalışır." : "";
    if (el.className !== "kotu") { el.textContent = this.mt5Yazisi(); el.className = acik ? "iyi" : "uyari"; }
  },
  mt5Yazisi() { return this.mt5 ? "● Canlı" : this.mt5Baglaniyor ? "● Canlı (MT5 bağlanıyor…)" : this.mt5Neden === "kapali" ? "● Canlı (MT5 kapalı)" : this.mt5Neden ? "● Canlı (MT5 yok: yalnızca kripto)" : "● Canlı (MT5 kapalı)"; },

  acikMi(ad) {
    const s = this.bilgi[ad]; if (!s) return true;
    return s.kaynak !== "mt5" || (s.t && Date.now() - s.t < 10 * 60e3);
  },

  // Sunucuya bu tarayıcının hangi sembolleri canlı izlediğini söyle (listede olmayan bir sembol grafikte açıksa)
  izlenenleriBildir() {
    const acik = this.hucreler.map(h => h.s?.ad).filter(Boolean);
    veri.izle([...new Set([...acik, ...(this.alarmlar?.semboller() || [])])]);
  },

  // ---- Düzen ----
  duzenKur(tip, durumlar) {
    const d = DUZENLER[tip] || DUZENLER["1"];
    this.duzen = tip;
    const kutu = document.getElementById("hucreler");
    kutu.style.gridTemplate = d.izgara;
    kutu.style.gridTemplateAreas = d.alanlar ? d.alanlar[0] : "";
    // Fazla hücreleri kaldır, eksikleri ekle
    while (this.hucreler.length > d.sayi) { const h = this.hucreler.pop(); h.tekrar?.bitir(true); h.k && klinecharts.dispose(h.el); h.kutu.remove(); }  // kaldırılan hücrenin tekrarı arka planda sürmesin (P4)
    const ornek = this.aktif?.durum() || durumlar[0] || { s: "BTCUSDT", tf: "1h" };
    for (let i = this.hucreler.length; i < d.sayi; i++) {
      const el = document.createElement("div");
      if (d.alanlar) el.style.gridArea = "abcdefgh"[i];
      kutu.appendChild(el);
      const { gostergeler: _g, ...ornekDurum } = ornek;
      const dur = durumlar[i] || { ...ornekDurum };  // gostergeler alanı yok: ilk kurulumdaki gibi hacimle gelir (R21)
      const h = new Grafik(el, this, dur);
      this.hucreler.push(h);
      this.sanal?.alsatHazirla(h);
      const s = this.bilgi[dur.s] || this.bilgi[this.semboller[0]] || Object.values(this.bilgi)[0];
      this.gostergeler.kur(h, dur.gostergeler);
      if (s) h.ac(s, TF[dur.tf] ? dur.tf : "1h");
    }
    this.hucreler.forEach((h, i) => { if (d.alanlar) h.kutu.style.gridArea = "abcdefgh"[i]; else h.kutu.style.gridArea = ""; });
    kutu.classList.toggle("coklu", d.sayi > 1);
    if (!this.hucreler.includes(this.aktif)) this.aktifYap(this.hucreler[0]);
    this.izlenenleriBildir();
    this.kaydet();
  },

  aktifYap(h) {
    if (!h || this.aktif === h) return;
    this.aktif = h;
    this.hucreler.forEach(x => x.kutu.classList.toggle("aktif", x === h));
    this.ustGuncelle();
    this.liste?.sec(h.s?.ad);
    this.cizimler?.aktifDegisti(h);
    this.kaydet();
  },

  sembolSec(ad, h = this.aktif) {
    const s = this.bilgi[ad]; if (!s || !h) return;
    const hedefler = this.esitle.sembol ? this.hucreler : [h];
    hedefler.forEach(x => x.ac(s, x.tf));
    this.liste.sec(this.aktif?.s?.ad);
    this.ustGuncelle(); this.izlenenleriBildir(); this.baslikYaz();
  },

  tfSec(tf, aralik = null) {
    const hedefler = this.esitle.tf ? this.hucreler : [this.aktif];
    hedefler.forEach(x => x.ac(x.s, tf, x === this.aktif ? aralik : null));
    this.ustGuncelle();
  },

  // Artı imlecini diğer grafiklere yansıt
  imlecYay(kaynak, c) {
    if (!this.esitle.imlec || this.hucreler.length < 2) return;
    for (const h of this.hucreler) {
      if (h === kaynak) continue;
      h._disImlec = true;
      try {
        if (!c || c.timestamp == null) h.k.executeAction("onCrosshairChange", null);
        else {
          const x = h.k.convertToPixel({ timestamp: c.timestamp }, { paneId: "candle_pane" })?.x;
          const ayniSembol = h.s?.ad === kaynak.s?.ad && c.kLineData && c.paneId === "candle_pane";
          const deger = [].concat(kaynak.k.convertFromPixel([{ y: c.y }], { paneId: "candle_pane" }) || [])[0]?.value;  // dizi döner (S7)
          const y = ayniSembol && deger != null ? [].concat(h.k.convertToPixel({ value: deger }, { paneId: "candle_pane" }) || [])[0]?.y ?? h.k.convertToPixel({ value: deger }, { paneId: "candle_pane" })?.y : -1000;
          if (x != null) h.k.executeAction("onCrosshairChange", { x, y: y ?? -1000, paneId: "candle_pane" });
        }
      } catch {}
      h._disImlec = false;
    }
  },

  // Kaydırmayı/zamanı diğer grafiklere yansıt
  zamanYay(kaynak) {
    if (!this.esitle.zaman || this.hucreler.length < 2 || this._zamanKilidi) return;
    const liste = kaynak.k.getDataList(), r = kaynak.k.getVisibleRange();
    const son = liste[Math.min(r.to - 1, liste.length - 1)]; if (!son) return;
    this._zamanKilidi = true;  // senkron kilit: 50 ms zamanlayıcı sürüklemenin son hareketini yutuyordu (S22)
    try { for (const h of this.hucreler) if (h !== kaynak) { try { h.k.scrollToTimestamp(son.timestamp); } catch {} } }
    finally { this._zamanKilidi = false; }
  },

  kaydet(hemen = false) {
    if (!this.hucreler.length) return;
    clearTimeout(this._kz);
    const yaz = () => kayit.yaz({
      duzen: { tip: this.duzen, aktif: this.hucreler.indexOf(this.aktif), hucreler: this.hucreler.map(h => h.durum()) },
      esitle: this.esitle, favoriTf: this.favoriTf,
    });
    if (hemen) yaz(); else this._kz = setTimeout(yaz, 300);
  },

  baslikYaz() {
    const s = this.aktif?.s; if (!s) return;
    const b = this.bilgi[s.ad];
    const tk = this.aktif.tekrar;
    if (tk?.tam) { document.title = `${s.ad} ${sayi(tk.tam[tk.i]?.close, s.ondalik)} · tekrar`; return; }  // canlı fiyat geleceği gösterirdi (S10)
    const fark = b?.p != null && b.onceki ? (b.p - b.onceki) / b.onceki * 100 : null;
    document.title = `${s.ad} ${sayi(b?.p, s.ondalik)} ${fark == null ? "" : (fark >= 0 ? "▲ " : "▼ ") + isaretli(fark, 2, "%")}`;
  },

  // ---- Üst çubuk ----
  ustCubuk() {
    document.getElementById("sembol-dugme").onclick = () => sembolArama(this, ad => this.sembolSec(ad));
    document.getElementById("sembol-ekle").onclick = () => sembolArama(this, ad => this.karsilastir(ad), { baslik: "Sembol karşılaştır veya ekle", karsilastir: true });
    document.getElementById("tf-menu-dugme").onclick = e => this.tfMenusu(e.currentTarget);
    document.getElementById("tip-dugme").onclick = e => menuAc(e.currentTarget, m => {
      for (const [k, v] of Object.entries(GRAFIK_TIPLERI)) {
        const o = document.createElement("div"); o.className = "oge" + (this.aktif.tip === k ? " secili" : "");
        o.innerHTML = `<span style="width:18px;text-align:center">${v.ikon}</span>${v.ad}`;
        o.onclick = () => { menuKapat(); this.aktif.tipAyarla(k); this.ustGuncelle(); };
        m.appendChild(o);
      }
    });
    document.getElementById("gosterge-dugme").onclick = () => this.gostergeler.pencere(this.aktif);
    document.getElementById("editor-dugme").onclick = () => (this.editor.p && !this.editor.p.hidden ? this.editor.kapat() : this.editor.ac2 && this.editor.yol ? this.editor.goster() : this.editor.yeni());
    document.getElementById("alarm-dugme").onclick = () => this.alarmlar.yeni(this.aktif);
    document.getElementById("tekrar-dugme").onclick = () => this.tekrarBaslat();
    document.getElementById("duzen-dugme").onclick = e => this.duzenMenusu(e.currentTarget);
    document.getElementById("ayar-dugme").onclick = () => ayarlarPenceresi();
    document.getElementById("geri-al").onclick = () => this.cizimler.geriAl();
    document.getElementById("yinele").onclick = () => this.cizimler.yinele();
    document.getElementById("foto-dugme").onclick = e => this.fotoMenusu(e.currentTarget);
    document.getElementById("yardim-dugme").onclick = () => this.kisayolYardimi();
    document.getElementById("tam-ekran").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    this.tfFavorileriCiz();
  },

  tfFavorileriCiz() {
    const k = document.getElementById("tf-favoriler"); k.innerHTML = "";
    const sirali = this.favoriTf.filter(t => TF[t]).sort((a, b) => TF[a].ms - TF[b].ms);  // saniyelik ve özel dilimler de (S25)
    for (const tf of sirali) {
      const b = document.createElement("button"); b.className = "dugme"; b.dataset.tf = tf; b.textContent = TF[tf].etiket; b.title = TF[tf].ad;
      b.onclick = () => this.tfSec(tf); k.appendChild(b);
    }
    this.ustGuncelle();
  },

  tfMenusu(dugme) {
    menuAc(dugme, m => {
      const ozel = this.ozelTf || [];
      const gruplar = [["Saniye (yalnızca kripto)", ["1s", "5s", "15s", "30s"]], ...TF_GRUPLARI];
      if (ozel.length) gruplar.push(["Özel", ozel]);
      for (const [grup, liste] of gruplar) {
        const h = document.createElement("div"); h.className = "baslik"; h.textContent = grup; m.appendChild(h);
        for (const tf of liste) {
          const o = document.createElement("div"); o.className = "oge" + (this.aktif.tf === tf ? " secili" : "");
          const fav = this.favoriTf.includes(tf);
          o.innerHTML = `${TF[tf].ad}<span class="yildiz ${fav ? "acik" : ""}" title="Favorilere ekle/çıkar">${fav ? "★" : "☆"}</span>`;
          o.onclick = () => { menuKapat(); this.tfSec(tf); };
          o.querySelector(".yildiz").onclick = e => {
            e.stopPropagation();
            this.favoriTf = fav ? this.favoriTf.filter(x => x !== tf) : [...this.favoriTf, tf];
            this.tfFavorileriCiz(); this.kaydet(); menuKapat(); this.tfMenusu(dugme);
          };
          if (ozel.includes(tf)) {
            const sil = document.createElement("span"); sil.className = "sil"; sil.textContent = "✕"; sil.title = "Özel zaman dilimini sil";
            sil.onclick = e => { e.stopPropagation(); this.ozelTf = ozel.filter(x => x !== tf); this.favoriTf = this.favoriTf.filter(x => x !== tf); kayit.yaz({ ozelTf: this.ozelTf }); this.tfFavorileriCiz(); menuKapat(); this.tfMenusu(dugme); };
            o.appendChild(sil);
          }
          m.appendChild(o);
        }
      }
      const ay = document.createElement("div"); ay.className = "ayrac-yatay"; m.appendChild(ay);
      const ekle = document.createElement("div"); ekle.className = "oge"; ekle.innerHTML = "＋ Özel zaman dilimi ekle…";
      ekle.onclick = async () => {
        menuKapat();
        const y = await sor("Özel zaman dilimi (örn. 45d = 45 dakika, 3s = 3 saat, 2G = 2 gün, 10sn = 10 saniye)", "45d");
        const kod = this.tfKodu(y); if (!kod) { if (y) bildirim("Anlaşılmadı. Örnek: 45d, 3s, 2G, 10sn"); return; }
        tfEkle(kod); const standart = ["1s", "5s", "15s", "30s", ...TF_GRUPLARI.flatMap(g => g[1])]; if (!standart.includes(kod)) { this.ozelTf = [...new Set([...(this.ozelTf || []), kod])]; kayit.yaz({ ozelTf: this.ozelTf }); }
        this.tfSec(kod);
      };
      m.appendChild(ekle);
    });
  },

  // "45d" → 45m, "3s" → 3h, "2g" → 2d, "10sn" → 10s, "1h" (hafta) → 1w, "1a" → 1M
  tfKodu(yazi) {
    const m = String(yazi || "").trim().toLowerCase().match(/^(\d+)\s*(sn|d|s|g|h|a)?$/);
    if (!m) return null;
    const b = { sn: "s", d: "m", s: "h", g: "d", h: "w", a: "M" }[m[2] || "d"];
    const kod = +m[1] + b; // "0" ya da çözülemeyen değer kaydedilip sonraki açılışları çökertiyordu (S2)
    return TF[kod] ? kod : null;
  },

  duzenMenusu(dugme) {
    menuAc(dugme, m => {
      const h = document.createElement("div"); h.className = "baslik"; h.textContent = "Düzen"; m.appendChild(h);
      for (const [k, d] of Object.entries(DUZENLER)) {
        const o = document.createElement("div"); o.className = "oge" + (this.duzen === k ? " secili" : "");
        o.innerHTML = `<span class="duzen-ikon d${k}"></span>${d.ad}`;
        o.onclick = () => { menuKapat(); this.duzenKur(k, this.hucreler.map(x => x.durum())); };
        m.appendChild(o);
      }
      // Kayıtlı yerleşimler (TradingView'daki "grafik yerleşimleri")
      const yer = kayit.veri.yerlesimler || {};
      const h3 = document.createElement("div"); h3.className = "baslik"; h3.textContent = "Kayıtlı yerleşimler"; m.appendChild(h3);
      for (const ad of Object.keys(yer)) {
        const o = document.createElement("div"); o.className = "oge"; o.innerHTML = `${kacis(ad)}<span class="sil" title="Sil">✕</span>`;
        o.onclick = () => { menuKapat(); const y = yer[ad]; this.esitle = { ...this.esitle, ...(y.esitle || {}) }; this.duzenKur(y.tip, y.hucreler); this.hucreler.forEach((h, i) => { const d = y.hucreler[i]; if (!d) return; this.gostergeler.hepsiniSil(h); for (const g of d.gostergeler || []) this.gostergeler.ekle(h, g.ad, g); if (this.bilgi[d.s]) h.ac(this.bilgi[d.s], d.tf); if (d.tip && d.tip !== h.tip) h.tipAyarla(d.tip); h.olcek = { tip: "normal", ters: false, ...(d.olcek || {}) }; h.olcekUygula(); }); this.izlenenleriBildir(); this.ustGuncelle(); this.kaydet(); bildirim(`"${kacis(ad)}" yerleşimi açıldı`); };  // (S4, S28)
        o.querySelector(".sil").onclick = e => { e.stopPropagation(); delete yer[ad]; kayit.yaz({ yerlesimler: yer }); o.remove(); };
        m.appendChild(o);
      }
      const kaydetO = document.createElement("div"); kaydetO.className = "oge"; kaydetO.innerHTML = "💾 Bu yerleşimi kaydet…";
      kaydetO.onclick = async () => { menuKapat(); const ad = await sor("Yerleşim adı"); if (!ad) return; yer[ad] = structuredClone({ tip: this.duzen, hucreler: this.hucreler.map(h => h.durum()), esitle: this.esitle }); kayit.yaz({ yerlesimler: yer }); bildirim(`"${kacis(ad)}" kaydedildi`); };
      m.appendChild(kaydetO);
      const h2 = document.createElement("div"); h2.className = "baslik"; h2.textContent = "Grafikler arasında eşitle"; m.appendChild(h2);
      for (const [k, ad] of [["sembol", "Sembol"], ["tf", "Zaman dilimi"], ["imlec", "Artı imleci"], ["zaman", "Zaman (kaydırma)"]]) {
        const o = document.createElement("div"); o.className = "oge";
        o.innerHTML = `<input type="checkbox" ${this.esitle[k] ? "checked" : ""}> ${ad}`;
        o.onclick = e => { e.stopPropagation(); this.esitle[k] = !this.esitle[k]; o.querySelector("input").checked = this.esitle[k]; this.kaydet(); };
        m.appendChild(o);
      }
    });
  },

  fotoMenusu(dugme) {
    menuAc(dugme, m => {
      const oge = (y, f) => { const o = document.createElement("div"); o.className = "oge"; o.innerHTML = y; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); };
      const resim = () => this.aktif.k.getConvertPictureUrl(true, "png", ayarlar.deger("arkaplan"));
      oge("⬇ Grafik resmini indir", () => {
        const a = document.createElement("a"); a.href = resim();
        a.download = `${this.aktif.s.ad}_${this.aktif.tf}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.png`; a.click();
      });
      oge("⧉ Resmi panoya kopyala", async () => {
        try { const b = await (await fetch(resim())).blob(); await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); bildirim("Resim panoya kopyalandı"); }
        catch { bildirim("Panoya kopyalanamadı"); }
      });
    });
  },

  ustGuncelle() {
    const h = this.aktif; if (!h?.s) return;
    document.getElementById("sembol-ad").textContent = h.s.ad;
    document.getElementById("sembol-ikon").outerHTML = ikonHtml(h.s.ad).replace('class="ikon"', 'class="ikon" id="sembol-ikon"');
    document.querySelectorAll("#tf-favoriler .dugme").forEach(b => b.classList.toggle("secili", b.dataset.tf === h.tf));
    const tfd = document.getElementById("tf-menu-dugme");
    tfd.textContent = this.favoriTf.includes(h.tf) ? "▾" : `${TF[h.tf]?.etiket || h.tf} ▾`;
    tfd.classList.toggle("secili", !this.favoriTf.includes(h.tf));
    const t = GRAFIK_TIPLERI[h.tip] || GRAFIK_TIPLERI.candle_solid;
    document.getElementById("tip-dugme").innerHTML = `<span>${t.ikon}</span>`;
    document.getElementById("tip-dugme").title = t.ad;
    document.querySelectorAll("#olcek-dugmeleri .dugme").forEach(b => b.classList.toggle("secili", (b.dataset.o === "ters" ? h.olcek.ters : h.olcek.tip === b.dataset.o)));
    this.baslikYaz();
  },

  // ---- Alt çubuk ----
  altCubuk() {
    const k = document.getElementById("araliklar");
    for (const [etiket, ad, tf, ms] of ARALIKLAR) {
      const b = document.createElement("button"); b.className = "dugme"; b.textContent = etiket; b.title = `${ad} (${TF[tf].ad})`;
      b.onclick = () => this.tfSec(tf, typeof ms === "number" ? { ad: "ms", ms } : { ad: ms });
      k.appendChild(b);
    }
    const o = document.getElementById("olcek-dugmeleri");
    for (const [kod, yazi, ipucu] of [["yuzde", "%", "Yüzde ölçek"], ["log", "log", "Logaritmik ölçek"], ["ters", "⇅", "Ölçeği ters çevir"]]) {
      const b = document.createElement("button"); b.className = "dugme"; b.dataset.o = kod; b.textContent = yazi; b.title = ipucu;
      b.onclick = () => {
        const h = this.aktif;
        if (kod === "ters") h.olcekAyarla("ters", !h.olcek.ters);
        else h.olcekAyarla("tip", h.olcek.tip === kod ? "normal" : kod);
        this.ustGuncelle();
      };
      o.appendChild(b);
    }
    document.getElementById("saat").onclick = () => ayarlarPenceresi(4);
  },

  saat() {
    const tz = ayarlar.deger("saatDilimi");
    const simdi = new Date();
    const saat = simdi.toLocaleTimeString("tr-TR", { timeZone: tz, hour12: false });
    const fark = tzFarki(simdi.getTime(), tz);  // (S20)
    const dk = Math.round(fark / 6e4), isaret = dk >= 0 ? "+" : "−", sa = Math.floor(Math.abs(dk) / 60), kalan = Math.abs(dk) % 60;
    document.getElementById("saat").textContent = `${saat} UTC${isaret}${sa}${kalan ? ":" + String(kalan).padStart(2, "0") : ""}`;
  },

  // ---- Sağ kenar: izleme listesi / alarmlar / nesne ağacı ----
  sagCubuk() {
    const paneller = { liste: "liste-panel", alarmlar: "alarm-panel", nesneler: "nesne-panel" };
    const sec = ad => {
      document.querySelectorAll("#sag-ikonlar .dugme").forEach(b => b.classList.toggle("secili", b.dataset.p === ad));
      for (const [k, id] of Object.entries(paneller)) document.getElementById(id).hidden = k !== ad;
      if (ad === "nesneler") this.cizimler.nesneAgaci();
      if (ad === "alarmlar") this.alarmlar.panel();
      kayit.yaz({ sagPanel: ad });
    };
    document.querySelectorAll("#sag-ikonlar .dugme").forEach(b => (b.onclick = () => sec(b.dataset.p)));
    sec(kayit.veri.sagPanel || "liste");
    document.getElementById("liste-ekle").onclick = () => sembolArama(this, ad => this.listeyeEkle(ad), { baslik: "Listeye sembol ekle", coklu: true });
  },

  async listeyeEkle(ad) {
    if (this.semboller.includes(ad)) { this.sembolSec(ad); return; }
    await veri.listeAyarla([...this.semboller, ad]);
  },
  async listedenCikar(ad) { await veri.listeAyarla(this.semboller.filter(x => x !== ad)); },
  async listeSirala(yeni) { await veri.listeAyarla(yeni); },

  karsilastir(ad) {
    // Karşılaştırma: sembolü aynı grafikte yüzde ölçekli çizgi olarak ekle
    this.gostergeler.karsilastirmaEkle(this.aktif, ad);
  },

  tutamac() {
    const t = document.getElementById("tutamac"), ana = document.getElementById("uygulama");
    const gen = kayit.veri.listeGenislik; if (gen) ana.style.setProperty("--liste-genislik", gen + "px");
    t.onmousedown = e => {
      e.preventDefault();
      const tasi = ev => { const g = Math.max(220, Math.min(700, innerWidth - ev.clientX - 44)); ana.style.setProperty("--liste-genislik", g + "px"); };
      const bit = ev => { removeEventListener("mousemove", tasi); removeEventListener("mouseup", bit); kayit.yaz({ listeGenislik: Math.max(220, Math.min(700, innerWidth - ev.clientX - 44)) }); };
      addEventListener("mousemove", tasi); addEventListener("mouseup", bit);
    };
  },

  tekrarBaslat() {
    const h = this.aktif;
    if (h.tekrar) { h.tekrar.bitir(); return; }
    new Tekrar(this, h);
  },

  // ---- Klavye kısayolları ----
  kisayollar() {
    addEventListener("keydown", e => {
      if (e.target?.closest?.("input, textarea, select, [contenteditable], .CodeMirror, #editor") || document.querySelector(".pencere-arka")) return;  // (S26)
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "y" || (e.shiftKey && k === "z"))) { e.preventDefault(); this.cizimler.yinele(); return; }  // önce: Ctrl+Shift+Z geri alıyordu (Q6)
      if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); this.cizimler.geriAl(); return; }
      if (this.cizimler.tus(e)) return;
      if (e.altKey && k === "r") { e.preventDefault(); this.aktif.k.scrollToRealTime(); this.aktif.k.setBarSpace(8); return; }
      if (e.altKey && k === "a") { e.preventDefault(); this.alarmlar.yeni(this.aktif); return; }
      if (e.altKey && e.key === "Enter") { e.preventDefault(); const ad = this.aktif?.s?.ad; if (ad) this.liste.bayrakDegistir(ad); return; }
      if (e.altKey && k === "i") { e.preventDefault(); this.cizimler.olcekHizala?.(); return; }
      if (e.key === "/" ) { e.preventDefault(); this.gostergeler.pencere(this.aktif); return; }
      if (e.key === "?") { e.preventDefault(); this.kisayolYardimi(); return; }
      if (e.key === ",") { e.preventDefault(); sembolArama(this, ad => this.sembolSec(ad)); return; }
      // Bir harf ya da rakam yazınca sembol arama açılır (TradingView'daki gibi)
      if (!e.ctrlKey && !e.altKey && !e.metaKey && /^[a-z0-9]$/i.test(e.key)) {
        e.preventDefault();
        if (/^[0-9]$/.test(e.key)) this.tfYaz(e.key);
        else sembolArama(this, ad => this.sembolSec(ad), { ilk: e.key });
      }
    }, true);
  },

  // Grafiğe sağ tıklayınca açılan menü (TradingView'daki gibi: tıklanan fiyattan alarm, yatay çizgi, ayarlar...)
  grafikMenusu(h, e, x, y) {
    if (!h?.s) return;
    this.aktifYap(h);
    menuKapat();
    const yer = h.k.getSize("candle_pane", "main");
    let fiyat = null;
    if (yer && y >= yer.top && y <= yer.top + yer.height && x <= yer.left + yer.width) {
      const p = h.k.convertFromPixel([{ x: x - yer.left, y: y - yer.top }], { paneId: "candle_pane" });
      const v = (Array.isArray(p) ? p[0] : p)?.value;
      if (Number.isFinite(v)) fiyat = +v.toFixed(h.s.ondalik);
    }
    const fy = fiyat != null ? sayi(fiyat, h.s.ondalik) : null;
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
    const oge = (yazi, f, kisa = "") => { const o = document.createElement("div"); o.className = "oge"; o.innerHTML = `${yazi}${kisa ? `<span class="kisayol">${kisa}</span>` : ""}`; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); };
    const ayrac = () => { const d = document.createElement("div"); d.className = "ayrac-yatay"; m.appendChild(d); };
    oge("↺ Grafiği sıfırla", () => { h.k.setBarSpace(8); h.k.scrollToRealTime(); }, "Alt+R");
    ayrac();
    if (fy) {
      oge(`⏰ Alarm ekle: ${h.s.ad} ${fy}`, () => this.alarmlar.yeni(h, h.s.ad, null, fiyat), "Alt+A");
      oge(`─ Yatay çizgi çiz: ${fy}`, () => {
        const son = h.k.getDataList().at(-1);
        h.k.createOverlay(this.cizimler.olusturma(h, { ad: "yatay", ayar: this.cizimler.ayarOf("yatay"), points: [{ timestamp: son?.timestamp ?? Date.now(), value: fiyat }] }));
        this.cizimler.kaydet(h);
      }, "Alt+H");
      oge(`⧉ Fiyatı kopyala: ${fy}`, () => navigator.clipboard?.writeText(fy).then(() => bildirim(`${fy} kopyalandı`, 1500)));
      if (this.sanal?.hesap && this.sanal.uygun(h, true)) { ayrac(); this.sanal.menuOgeleri(h, fiyat, oge); }
      ayrac();
    }
    oge("ƒx Gösterge ekle…", () => this.gostergeler.pencere(h), "/");
    oge("⧉ Nesne ağacı", () => document.querySelector('#sag-ikonlar .dugme[data-p="nesneler"]')?.click());
    const nc = this.cizimler.overlaylar(h).length, ng = this.gostergeler.liste(h).length;
    if (nc) oge(`🗑 ${nc} çizimi kaldır`, () => this.cizimler.hepsiniSil(h));
    if (ng) oge(`🗑 ${ng} göstergeyi kaldır`, () => this.gostergeler.hepsiniSil(h));
    ayrac();
    oge(`${h.olcek.tip === "log" ? "✓ " : ""}Logaritmik ölçek`, () => { h.olcekAyarla("tip", h.olcek.tip === "log" ? "normal" : "log"); this.ustGuncelle(); });
    oge(`${h.olcek.tip === "yuzde" ? "✓ " : ""}Yüzde ölçeği`, () => { h.olcekAyarla("tip", h.olcek.tip === "yuzde" ? "normal" : "yuzde"); this.ustGuncelle(); });
    oge(`${h.olcek.ters ? "✓ " : ""}Ölçeği ters çevir`, () => { h.olcekAyarla("ters", !h.olcek.ters); this.ustGuncelle(); });
    ayrac();
    oge("⚙ Ayarlar…", () => ayarlarPenceresi());
    document.body.appendChild(m);
    m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + "px";
    m.style.top = Math.min(e.clientY, innerHeight - m.offsetHeight - 8) + "px";
    disariKapat(m);
  },

  kisayolYardimi() {
    const liste = [
      ["Harf yaz", "Sembol ara"], ["Rakam yaz", "Zaman dilimi (5 → 5 dakika, 4s → 4 saat, 1G, 1H, 1A, 15sn)"], [",", "Sembol ara"], ["/", "Gösterge ekle"],
      ["Alt + T", "Trend çizgisi"], ["Alt + H", "Yatay çizgi"], ["Alt + J", "Yatay ışın"], ["Alt + V", "Dikey çizgi"], ["Alt + C", "Çapraz çizgi"], ["Alt + F", "Fib düzeltmesi"], ["Alt + Shift + R", "Dikdörtgen"],
      ["Alt + A", "Alarm ekle"], ["Alt + Enter", "Grafikteki sembole bayrak koy / kaldır"], ["Alt + R", "Grafiği sıfırla"], ["Ctrl + Z / Ctrl + Y", "Geri al / Yinele"], ["Ctrl + C / Ctrl + V", "Çizimi kopyala / yapıştır"],
      ["Ctrl (basılı tut)", "Çizerken ve sürüklerken mıknatıs (mıknatıs açıksa geçici kapatır)"], ["Shift (basılı tut)", "Çizerken düz çizgi; çizimi tutup sürüklerken yalnızca sağa-sola gider"], ["Sağ tık", "Grafik menüsü: tıklanan fiyattan alarm, yatay çizgi, ayarlar"], ["Delete", "Seçili çizimi sil"], ["Esc", "Çizimi iptal et / seçimi kaldır"], ["Enter / çift tık", "Çoklu çizgiyi bitir"], ["Shift + → / Shift + ↓", "Tekrar oynatmada ileri / oynat-duraklat"], ["?", "Bu pencere"],
    ];
    import("./pencere.js").then(({ pencere }) => pencere({ baslik: "Klavye kısayolları", genislik: 560, icerik: k => {
      k.innerHTML = `<table class="p-tablo">${liste.map(([t, a]) => `<tr><td style="color:var(--soluk);width:190px">${t}</td><td>${a}</td></tr>`).join("")}</table>`;
    } }));
  },

  // Rakam yazınca zaman dilimi değiştirme: "5" → 5 dakika, "1" + "h" gibi; TradingView'daki küçük kutu
  tfYaz(ilk) {
    document.getElementById("tf-yaz")?.remove();
    const d = document.createElement("div"); d.id = "tf-yaz"; d.innerHTML = `<input value="${ilk}"><small>Enter: dakika · "s" saat · "g" gün · "h" hafta · "a" ay · "sn" saniye</small>`;
    document.body.appendChild(d);
    const i = d.querySelector("input"); i.focus(); i.setSelectionRange(1, 1);
    const bitir = () => d.remove();
    i.onkeydown = e => {
      if (e.key === "Escape") return bitir();
      if (e.key !== "Enter") return;
      const kod = this.tfKodu(i.value);
      bitir(); if (!kod) { bildirim("Anlaşılmadı. Örnek: 5, 45d, 4s, 1G, 1H, 1A, 15sn", 3000); return; }
      tfEkle(kod); this.tfSec(kod);
    };
    i.onblur = bitir;
  },
};

window.uyg = uyg; // hata ayıklama için
uyg.basla().catch(e => { console.error(e); document.body.insertAdjacentHTML("beforeend", `<div class="acilis-hatasi">Açılış hatası: ${kacis(e.message)}</div>`); });
