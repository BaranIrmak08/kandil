// Çizim yöneticisi: sol araç çubuğu, çizim oluşturma, seçim çubuğu, ayar penceresi, şablonlar,
// geri al/yinele, sembol başına kayıt, grafikler arası eşitleme, nesne ağacı, kısayollar.
import { ARACLAR, ARAC, GRUPLAR, araclariKaydet, DUZLESTIR, DUZ, SECIM, tutamacCoz } from "./cizim_araclari.js";
import { kayit, menuAc, menuKapat, TF, disariKapat, kacis, yereldenUtc, utcdenYerel } from "./yardim.js";
import { pencere, baslik, satir, onayKutusu, secim, sayiGir, yaziGir, renkSec, kalinlikSec, stilSec, dugme, sor, bildirim } from "./pencere.js";
import { ayarlar } from "./ayarlar.js";

const GRUP = "cizim";
const kopya = x => JSON.parse(JSON.stringify(x));
// Sıra değeri: KLineChart üstüne gelinen çizime geçici 2^53 veriyor; diske o değer yazılınca "Öne getir" çalışmıyordu (Q5)
const zTemiz = z => (Number.isFinite(z) && Math.abs(z) < 1e6 ? z : 0);
const tfGrubu = tf => ({ s: "saniye", m: "dakika", h: "saat", d: "gun", w: "hafta", M: "ay" })[tf.slice(-1)] || "saat";  // saniye "saat" sayılıyordu (Q26)
const IMLECLER = [["arti", "＋", "Artı"], ["nokta", "•", "Nokta"], ["ok", "➚", "Ok"], ["silgi", "⌫", "Silgi"]];

export class CizimYoneticisi {
  constructor(uyg) {
    this.u = uyg;
    araclariKaydet();
    this.veri = kayit.veri.cizimler || {};          // sembol -> [çizim]
    this.sablonlar = kayit.veri.cizimSablonlari || {}; // araç -> {ad: ayar}
    this.varsayilan = kayit.veri.cizimVarsayilan || {}; // araç -> ayar
    this.sonAraclar = kayit.veri.sonAraclar || {};
    const t = kayit.veri.cizimTercih || {};
    this.miknatis = t.miknatis || "yok"; this.modKoru = !!t.modKoru; this.hepsiKilitli = !!t.hepsiKilitli; this.hepsiGizli = !!t.hepsiGizli; this.imlec = t.imlec || "arti";
    this.gecmis = {}; this.secili = null; this.cizilen = null; this.aktifArac = null; this.pano = null;
    document.addEventListener("dblclick", e => { if (this.cizilen && ARAC[this.cizilen.ad]?.cokNoktali && e.target.closest(".hucre")) this.cokNoktaliBitir(); });
    // Ctrl basılıyken mıknatıs geçici olarak tersine döner (kapalıysa açılır, açıksa kapanır) — TradingView'daki gibi
    this.ctrl = false;
    const ctrlAyarla = v => { if (this.ctrl === v) return; this.ctrl = v; this.modlariUygula(); this.mkDugme?.classList.toggle("gecici", v); };
    addEventListener("keydown", e => { if (e.key === "Control") ctrlAyarla(true); }, true);
    addEventListener("keyup", e => { if (e.key === "Control") ctrlAyarla(false); }, true);
    addEventListener("blur", () => ctrlAyarla(false));
    // Fare olaylarında Ctrl bilgisi her zaman doğru gelir (tuş başka pencerede bırakıldıysa düzelt)
    addEventListener("mousemove", e => { if (e.ctrlKey !== this.ctrl) ctrlAyarla(e.ctrlKey); }, true);
    // Shift basılıyken çizim düz: yatay ya da dikey (fare olayları grafikten önce yakalanır, durum hep güncel)
    this.shift = false;
    const shiftAyarla = e => { this.shift = !!e.shiftKey; };
    addEventListener("keydown", e => { if (e.key === "Shift") this.shift = true; }, true);
    addEventListener("keyup", e => { if (e.key === "Shift") this.shift = false; }, true);
    addEventListener("blur", () => { this.shift = false; });
    addEventListener("mousemove", shiftAyarla, true);
    addEventListener("mousedown", shiftAyarla, true);
    DUZ.uygula = (t, p) => this.duzlestir(t, p);
    DUZ.surukle = (t, p) => this.surukleDuzlestir(t, p);
    // Fare grafiğin dışında bırakılırsa KLineChart onPressedMoveEnd'i çağırmayabilir: sürükleme bayrağı yine düşsün
    window.addEventListener("pointerup", () => setTimeout(() => { this.surukleniyor = null; }, 0), true);
    // Ctrl + sol tıkla sürükle: seçim kutusu (kutunun içinde kalan çizimler birlikte seçilir)
    this.coklu = null; // { h }
    addEventListener("mousedown", e => this.kutuBaslat(e), true);
  }

  // ---------- Çoklu seçim ----------
  kutuBaslat(e) {
    if (e.button !== 0) return;
    const h = this.u.hucreler.find(x => x.el.contains(e.target)); if (!h) return;
    if (!(e.ctrlKey || e.metaKey) || this.cizilen || !h.s) { if (this.coklu) this.cokluBirak(); return; }
    e.preventDefault(); e.stopPropagation(); // grafik kaymasın
    this.u.aktifYap(h);
    const x0 = e.clientX, y0 = e.clientY;
    const kutu = document.createElement("div"); kutu.className = "secim-kutusu"; document.body.appendChild(kutu);
    const ciz = (x, y) => Object.assign(kutu.style, { left: Math.min(x0, x) + "px", top: Math.min(y0, y) + "px", width: Math.abs(x - x0) + "px", height: Math.abs(y - y0) + "px" });
    ciz(x0, y0);
    const hareket = ev => { ev.preventDefault(); ev.stopPropagation(); ciz(ev.clientX, ev.clientY); };
    const birak = ev => {
      ev.stopPropagation();
      removeEventListener("mousemove", hareket, true); removeEventListener("mouseup", birak, true); kutu.remove();
      if (Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return; // sürüklemedi
      const r = h.el.getBoundingClientRect();
      this.kutuylaSec(h, Math.min(x0, ev.clientX) - r.left, Math.min(y0, ev.clientY) - r.top, Math.max(x0, ev.clientX) - r.left, Math.max(y0, ev.clientY) - r.top);
    };
    addEventListener("mousemove", hareket, true); addEventListener("mouseup", birak, true);
  }
  // Bütün noktaları kutunun içinde kalan (görünür) çizimleri seç; koordinatlar grafik öğesine göre
  kutuylaSec(h, x1, y1, x2, y2) {
    const yer = h.k.getSize("candle_pane", "main"); if (!yer) return;
    const icinde = p => {
      const c = h.k.convertToPixel({ timestamp: p.timestamp, value: p.value }, { paneId: "candle_pane" });
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return false;
      const x = c.x + yer.left, y = c.y + yer.top;
      return x >= x1 && x <= x2 && y >= y1 && y <= y2;
    };
    const secilen = this.overlaylar(h).filter(o => o.visible !== false && o.points.length && o.points.every(icinde));
    this.cokluBirak();
    if (!secilen.length) return;
    this.secili = null;
    this.coklu = { h };
    for (const o of secilen) SECIM.add(o.extendData.kimlik);
    this.cokluYenile();
  }
  // Çubuktaki açılır listeden seçince odağı bırak: yoksa Delete / Ctrl+Z gibi kısayollar listeye gider, çalışmaz
  secBirak(f) { return v => { f(v); const el = document.activeElement; if (el?.tagName === "SELECT") el.blur(); }; }
  cokluListe() {
    if (!this.coklu) return [];
    return this.overlaylar(this.coklu.h).filter(o => SECIM.has(o.extendData.kimlik));
  }
  // Tutamaçları yeniden çiz ve çubuğu güncelle (silinmiş olanlar seçimden düşer)
  cokluYenile() {
    const l = this.cokluListe();
    if (!l.length) { this.cokluBirak(); return; }
    for (const k of [...SECIM]) if (!l.some(o => o.extendData.kimlik === k)) SECIM.delete(k);
    for (const o of l) this.coklu.h.k.overrideOverlay({ id: o.id, extendData: o.extendData });
    this.cokluCubuk();
  }
  cokluBirak() {
    const c = this.coklu; if (!c) return;
    const l = this.cokluListe(); this.coklu = null; SECIM.clear();
    for (const o of l) c.h.k.overrideOverlay({ id: o.id, extendData: o.extendData });
    document.querySelectorAll(".cizim-cubugu").forEach(x => x.remove());
    if (this.secili) this.seciliCubuk();
  }
  cokluAyar(degisen) { // yalnızca o ayarı olan çizimlere uygula, geçmişe tek adım yaz
    const h = this.coklu.h;
    for (const o of this.cokluListe()) {
      const a = o.extendData.ayar, d = {};
      for (const [k, v] of Object.entries(degisen)) {
        if (k === "renk" && a.renk === undefined) { if (a.yaziRenk !== undefined) d.yaziRenk = v; }
        else if (a[k] !== undefined) d[k] = v;
      }
      if (Object.keys(d).length) this.ayarDegistir(h, o.id, d, false);
    }
    this.kaydet(h);
  }
  cokluKilit() {
    const h = this.coklu.h, l = this.cokluListe();
    const kilitle = !l.every(o => o._kilit ?? o.lock);
    for (const o of l) { o._kilit = kilitle; h.k.overrideOverlay({ id: o.id, lock: kilitle || this.hepsiKilitli }); }
    this.kaydet(h); this.cokluCubuk();
  }
  cokluSil() {
    const h = this.coklu.h, l = this.cokluListe();
    this.coklu = null; SECIM.clear();
    for (const o of l) h.k.removeOverlay({ id: o.id });
    document.querySelectorAll(".cizim-cubugu").forEach(x => x.remove());
    this.kaydet(h);
    bildirim(`${l.length} çizim kaldırıldı (Ctrl+Z ile geri al)`, 1800);
  }
  cokluCubuk() {
    document.querySelectorAll(".cizim-cubugu").forEach(x => x.remove());
    const l = this.cokluListe(); if (!l.length) return;
    const h = this.coklu.h, ayarlar = l.map(o => o.extendData.ayar);
    const ilk = k => ayarlar.find(a => a[k] !== undefined)?.[k];
    const c = document.createElement("div"); c.className = "cizim-cubugu";
    c.addEventListener("mousedown", e => e.stopPropagation());
    const sayac = document.createElement("span"); sayac.className = "coklu-sayi"; sayac.textContent = `${l.length} çizim`; c.appendChild(sayac);
    const renk = ilk("renk") ?? ilk("yaziRenk");
    if (renk !== undefined) c.appendChild(renkSec(renk, v => this.cokluAyar({ renk: v })));
    const kal = ayarlar.map(a => a.kalinlik).find(k => k !== undefined && k <= 4);
    if (kal !== undefined) c.appendChild(kalinlikSec(kal, this.secBirak(v => this.cokluAyar({ kalinlik: v }))));
    const stil = ilk("stil");
    if (stil !== undefined) c.appendChild(stilSec(stil, this.secBirak(v => this.cokluAyar({ stil: v }))));
    const dugme = (ikon, ad, f) => { const b = document.createElement("button"); b.className = "dugme"; b.innerHTML = ikon; b.title = ad; b.onclick = f; c.appendChild(b); };
    dugme(l.every(o => o._kilit ?? o.lock) ? "🔒" : "🔓", "Hepsini kilitle / kilidi aç", () => this.cokluKilit());
    dugme("🗑", "Hepsini kaldır (Delete)", () => this.cokluSil());
    dugme("✕", "Seçimi bırak (Esc)", () => this.cokluBirak());
    c.title = "Seçili çizimler";
    h.kutu.appendChild(c);
    c.style.left = Math.max(8, (h.kutu.clientWidth - c.offsetWidth) / 2) + "px"; c.style.top = "54px";
  }

  // Çizerken Shift: yeni nokta bir öncekine göre 0° / 45° / 90° katlarına oturur
  duzlestir(t, { performPointIndex: i, points, performPoint: b }) {
    if (!this.shift || !this.cizilen || i < 1 || (DUZLESTIR[t.ad] !== "hepsi" && i !== 1)) return;
    this.duzNokta(this.cizilen.h.k, points[i - 1], b);
  }
  // Bitmiş çizimin noktasını sürüklerken Shift: komşu noktaya göre aynı kilit
  // KLineChart override() ile nokta verilen her çağrıda da (yeniden yükleme, geri al) bunu çalıştırır: yalnızca gerçekten
  // sürüklenen çizimde ve o çizimin kendi grafiğiyle düzleştir; yoksa Shift basılıyken yüklenen çizimler bükülür (Q4)
  surukleDuzlestir(t, { performPointIndex: i, points }) {
    if (!this.shift || !this.surukleniyor || typeof i !== "number" || !points[i]) return;
    let komsu;
    if (DUZLESTIR[t.ad] === "hepsi") komsu = i > 0 ? i - 1 : 1;   // çoklu çizgi: önceki nokta (ilk noktada sonraki)
    else if (i <= 1) komsu = 1 - i;                               // ilk kenar: diğer ucu
    else return;                                                  // kanal genişliği gibi noktalar serbest
    const h = this.surukleniyor; if (!h?.k || !points[komsu]) return;
    this.duzNokta(h.k, points[komsu], points[i]);
  }
  // Bitmiş çizimin tamamını sürüklerken Shift: yalnızca sağa-sola gider, fiyatı değişmez.
  // KLineChart noktaları önce kaydırır (eventPressedOtherMove), sonra bunu çağırır; fiyatları sürükleme başındakine geri koy.
  // Tek nokta sürüklemesi (figureType "point") surukleDuzlestir'de.
  // Ek tutamaç (kenar ortası vb.) sürükleniyorsa: KLineChart bütün noktaları kaydırdı; yalnızca tutamacın
  // oynattığı noktaların zamanını (xi) / fiyatını (yi) al, gerisini sürükleme başındaki hâline döndür.
  yatayTasi(e) {
    const o = e.overlay, bas = o._prevPressedPoints, tut = o._tutamac;
    if (tut && bas?.length) {
      o.points = bas.map((p, i) => {
        const yeni = { ...p }, kayan = o.points[i];
        if (kayan && tut.xi.includes(i)) { yeni.timestamp = kayan.timestamp; if (kayan.dataIndex != null) yeni.dataIndex = kayan.dataIndex; }
        if (kayan && tut.yi.includes(i)) yeni.value = kayan.value;
        return yeni;
      });
      return;
    }
    if (!this.shift) return;
    if (e.chart?.getChartStore?.()?.getPressedOverlayInfo?.()?.figureType === "point" || !bas?.length) return;
    o.points.forEach((p, i) => { if (Number.isFinite(bas[i]?.value)) p.value = bas[i].value; });
  }
  // b noktasını a'ya göre ekranda en yakın 0° / 45° / 90° yönüne oturt (b yerinde değiştirilir)
  duzNokta(k, a, b) {
    if (!a || !b) return;
    const pane = { paneId: "candle_pane" };
    const piksel = n => k.convertToPixel(n.dataIndex != null ? { dataIndex: n.dataIndex, value: n.value } : { timestamp: n.timestamp, value: n.value }, pane);
    const pa = piksel(a), pb = piksel(b);
    if (!pa || !pb || [pa.x, pa.y, pb.x, pb.y].some(v => !Number.isFinite(v))) return;
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const aci = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI; // 0 = yatay, 90 = dikey
    if (aci < 22.5) b.value = a.value;                                                            // 0° / 180°
    else if (aci > 67.5) { b.timestamp = a.timestamp; if (a.dataIndex != null) b.dataIndex = a.dataIndex; } // 90°
    else {                                                                                        // 45°: x yerinde, y ona göre
      const y = pa.y + Math.sign(dy) * Math.abs(dx);
      const p = k.convertFromPixel([{ x: pb.x, y }], pane), v = (Array.isArray(p) ? p[0] : p)?.value;
      if (Number.isFinite(v)) b.value = v;
    }
  }

  // ---------- Tercihler ----------
  tercihKaydet() { kayit.yaz({ cizimTercih: { miknatis: this.miknatis, modKoru: this.modKoru, hepsiKilitli: this.hepsiKilitli, hepsiGizli: this.hepsiGizli, imlec: this.imlec } }); }
  mod() {
    const acik = this.miknatis !== "yok", etkin = this.ctrl ? !acik : acik;
    if (!etkin) return "normal";
    return this.miknatis === "zayif" ? "weak_magnet" : "strong_magnet";
  }
  // Bütün çizimlere (çizilmekte olan dahil) şu anki mıknatıs modunu uygula
  modlariUygula() {
    const m = this.mod();
    for (const h of this.u.hucreler) for (const o of h.k.getOverlays({ groupId: GRUP })) h.k.overrideOverlay({ id: o.id, mode: m });
  }
  ayarOf(ad) { return { ...kopya(ARAC[ad].ayar), ...kopya(this.varsayilan[ad] || {}) }; }

  // Artı imleci türü ve tutamaç stilleri (Grafik.stilUygula sonunda çağrılır)
  imlecUygula(h) {
    const goster = this.imlec === "arti";
    h.k.setStyles({
      crosshair: { horizontal: { show: goster }, vertical: { show: goster || this.imlec === "nokta" } },
      overlay: { point: { color: "#ffffff", borderColor: "#2962ff", borderSize: 1.5, radius: 4.5, activeColor: "#2962ff", activeBorderColor: "rgba(41,98,255,0.35)", activeBorderSize: 4, activeRadius: 5 } },
    });
    h.el.style.cursor = this.imlec === "ok" ? "default" : this.imlec === "silgi" ? "not-allowed" : "crosshair";
  }

  // ---------- Sol araç çubuğu ----------
  aracCubugu(kutu) {
    this.kutu = kutu; kutu.innerHTML = "";
    const grupDugmesi = (ikon, baslikYazi, menuIcerik, tikla) => {
      const g = document.createElement("div"); g.className = "arac-grup";
      const b = document.createElement("button"); b.className = "dugme"; b.innerHTML = ikon; b.title = baslikYazi; b.onclick = tikla;
      const ok = document.createElement("button"); ok.className = "dugme ok"; ok.textContent = "›"; ok.title = "Diğer araçlar";
      ok.onclick = e => { e.stopPropagation(); const m = menuAc(g, menuIcerik); m.classList.add("arac-menu"); const r = g.getBoundingClientRect(); m.style.left = r.right + 4 + "px"; m.style.top = Math.min(r.top, innerHeight - m.offsetHeight - 8) + "px"; };
      g.append(b, ok); kutu.appendChild(g); return b;
    };
    // İmleç
    const imlecB = grupDugmesi(IMLECLER.find(x => x[0] === this.imlec)[1], "İmleç", m => {
      for (const [k, ikon, ad] of IMLECLER) this.menuOgesi(m, `<span class="ikon-k">${ikon}</span>${ad}`, () => { this.imlec = k; this.tercihKaydet(); this.u.hucreler.forEach(h => this.imlecUygula(h)); imlecB.innerHTML = ikon; }, this.imlec === k);
    }, () => { this.imlec = this.imlec === "arti" ? "ok" : "arti"; this.tercihKaydet(); this.u.hucreler.forEach(h => this.imlecUygula(h)); imlecB.innerHTML = IMLECLER.find(x => x[0] === this.imlec)[1]; });
    this.ayrac(kutu);
    // Araç grupları
    this.grupDugmeleri = {};
    for (const g of GRUPLAR) {
      const son = this.sonArac(g.ad);
      const b = grupDugmesi(son.ikon, son.etiket, m => this.grupMenusu(m, g.ad), () => this.baslat(this.sonArac(g.ad).ad));
      b.dataset.grup = g.ad; this.grupDugmeleri[g.ad] = b;
    }
    this.ayrac(kutu);
    // Hızlı ölçü
    const olcu = this.basitDugme(kutu, "📏", "Ölçü (tarih ve fiyat aralığı)", () => this.baslat("tarihFiyatAraligi"));
    olcu.dataset.arac = "tarihFiyatAraligi";
    this.ayrac(kutu);
    // Mıknatıs
    const mk = grupDugmesi("🧲", "Mıknatıs modu", m => {
      for (const [k, ad] of [["yok", "Kapalı"], ["zayif", "Zayıf mıknatıs"], ["guclu", "Güçlü mıknatıs"]]) this.menuOgesi(m, ad, () => { this.miknatis = k; this.miknatisUygula(mk); }, this.miknatis === k);
    }, () => { this.miknatis = this.miknatis === "yok" ? "guclu" : "yok"; this.miknatisUygula(mk); });
    this.miknatisUygula(mk, false);
    const koru = this.basitDugme(kutu, "✏️", "Çizim modunu koru (araç çizimden sonra seçili kalır)", () => { this.modKoru = !this.modKoru; koru.classList.toggle("secili", this.modKoru); this.tercihKaydet(); });
    koru.classList.toggle("secili", this.modKoru);
    const kilit = this.basitDugme(kutu, "🔒", "Tüm çizimleri kilitle", () => { this.hepsiKilitli = !this.hepsiKilitli; kilit.classList.toggle("secili", this.hepsiKilitli); this.tercihKaydet(); this.hepsiniYenidenCiz(); });
    kilit.classList.toggle("secili", this.hepsiKilitli);
    const gizle = this.basitDugme(kutu, "👁", "Tüm çizimleri gizle", () => { this.hepsiGizli = !this.hepsiGizli; gizle.classList.toggle("secili", this.hepsiGizli); this.tercihKaydet(); this.hepsiniYenidenCiz(); });
    gizle.classList.toggle("secili", this.hepsiGizli);
    this.ayrac(kutu);
    const sil = this.basitDugme(kutu, "🗑", "Kaldır", () => menuAc(sil, m => {
      const n = this.liste(this.u.aktif).length, gn = this.u.gostergeler.liste(this.u.aktif).length;
      this.menuOgesi(m, `${n} çizimi kaldır`, () => this.hepsiniSil(this.u.aktif));
      this.menuOgesi(m, `${gn} göstergeyi kaldır`, () => this.u.gostergeler.hepsiniSil(this.u.aktif));
      this.menuOgesi(m, `${n} çizimi ve ${gn} göstergeyi kaldır`, () => { this.hepsiniSil(this.u.aktif); this.u.gostergeler.hepsiniSil(this.u.aktif); });
    }));
    // Menüyü aracın yanına konumla
    sil.addEventListener("click", () => setTimeout(() => { const m = document.getElementById("acik-menu"); if (m) { const r = sil.getBoundingClientRect(); m.style.left = r.right + 4 + "px"; m.style.top = Math.min(r.top, innerHeight - m.offsetHeight - 8) + "px"; } }));
  }
  ayrac(k) { const d = document.createElement("div"); d.className = "ayrac-yatay"; k.appendChild(d); }
  basitDugme(k, ikon, ad, f) { const b = document.createElement("button"); b.className = "dugme"; b.innerHTML = ikon; b.title = ad; b.onclick = f; k.appendChild(b); return b; }
  menuOgesi(m, html, f, secili) { const o = document.createElement("div"); o.className = "oge" + (secili ? " secili" : ""); o.innerHTML = html; o.onclick = () => { menuKapat(); f(); }; m.appendChild(o); return o; }
  miknatisUygula(b, kaydet = true) {
    b.classList.toggle("secili", this.miknatis !== "yok"); b.title = { yok: "Mıknatıs kapalı", zayif: "Zayıf mıknatıs", guclu: "Güçlü mıknatıs" }[this.miknatis];
    this.mkDugme = b;
    this.modlariUygula();
    if (kaydet) this.tercihKaydet();
  }
  grupMenusu(m, grup) {
    let alt = null;
    for (const t of ARACLAR.filter(x => x.grup === grup)) {
      if (t.alt !== alt) { alt = t.alt; const h = document.createElement("div"); h.className = "baslik"; h.textContent = alt; m.appendChild(h); }
      this.menuOgesi(m, `<span class="ikon-k">${t.ikon}</span>${t.etiket}${t.kisayol ? `<span class="kisayol">${t.kisayol}</span>` : ""}`, () => this.baslat(t.ad), this.aktifArac === t.ad);
    }
  }
  sonArac(g) { const t = ARAC[this.sonAraclar[g]]; return t?.grup === g ? t : ARACLAR.find(x => x.grup === g); }
  dugmeleriGuncelle() {
    for (const [g, b] of Object.entries(this.grupDugmeleri || {})) {
      const t = this.sonArac(g);
      b.innerHTML = t.ikon; b.title = t.etiket + (t.kisayol ? ` (${t.kisayol})` : "");
      b.classList.toggle("secili", !!this.aktifArac && ARAC[this.aktifArac]?.grup === g && this.aktifArac !== "tarihFiyatAraligi");
    }
    this.kutu?.querySelector('[data-arac="tarihFiyatAraligi"]')?.classList.toggle("secili", this.aktifArac === "tarihFiyatAraligi");
  }

  // ---------- Çizim başlat ----------
  baslat(ad, h = this.u.aktif) {
    const t = ARAC[ad]; if (!t || !h?.s) return;
    this.iptal(); this.cokluBirak();
    this.aktifArac = ad;
    if (ad !== "tarihFiyatAraligi") { this.sonAraclar[t.grup] = ad; kayit.yaz({ sonAraclar: this.sonAraclar }); }
    this.dugmeleriGuncelle();
    const id = h.k.createOverlay(this.olusturma(h, { ad, ayar: this.ayarOf(ad) }));
    this.cizilen = { h, id, ad };
    const ek = (DUZLESTIR[ad] ? " · Shift: düz" : "") + " · Esc / sağ tık: iptal";
    this.ipucu(h, t.cokNoktali ? `${t.etiket}: noktalara tıkla, bitirmek için çift tıkla veya Enter${ek}` : t.surekli ? `${t.etiket}: basılı tutup çiz` : `${t.etiket}: grafiğe tıkla${t.adim > 1 ? ` (${t.adim} nokta)` : ""}${ek}`);
  }
  ipucu(h, yazi) {
    h.kutu.querySelector(".ipucu-kutu")?.remove();
    if (!yazi) return;
    const d = document.createElement("div"); d.className = "ipucu-kutu"; d.textContent = yazi; h.kutu.appendChild(d);
  }
  iptal() {
    if (this.cizilen) {
      const { h, id } = this.cizilen; this.cizilen = null;
      const o = h.k.getOverlays({ id })[0];
      if (o && o.currentStep !== -1 && o.currentStep < o.totalStep) h.k.removeOverlay({ id });
      this.ipucu(h, null);
      this.secimiDusur(id);
    }
    this.aktifArac = null; this.dugmeleriGuncelle();
  }

  // Kaldırılan çizim seçiliyse üstteki çubuğu da kapat (KLineChart silinende onDeselected çağırmıyor)
  secimiDusur(id) { if (this.secili?.id === id) { this.secili = null; this.seciliCubuk(); } }

  // KLineChart'a verilecek çizim nesnesi (yeni ya da kayıttan)
  olusturma(h, c) {
    const t = ARAC[c.ad];
    const gorunur = !c.gizli && !this.hepsiGizli && (c.ayar?.gorunurluk?.[tfGrubu(h.tf)] ?? true);
    return {
      name: "tv_" + c.ad, groupId: GRUP, id: c.id, points: c.points,
      extendData: { ad: c.ad, ayar: c.ayar, kimlik: c.kimlik || c.id || "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), gizli: !!c.gizli, kilit: !!c.kilit, z: zTemiz(c.z) },
      lock: !!c.kilit || this.hepsiKilitli, visible: gorunur, mode: this.mod(), zLevel: zTemiz(c.z),
      onDrawEnd: e => { setTimeout(() => this.cizimBitti(h, e.overlay), 0); },
      onSelected: e => { if (this.coklu) this.cokluBirak(); this.secili = { h, id: e.overlay.id }; this.seciliCubuk(); },
      onDeselected: e => { if (this.secili?.id === e.overlay.id) { this.secili = null; this.seciliCubuk(); } },
      onPressedMoveStart: e => { e.overlay._tutamac = tutamacCoz(e.figure?.key); this.surukleniyor = h; },
      onPressedMoving: e => this.yatayTasi(e),
      onPressedMoveEnd: e => { if (e?.overlay) e.overlay._tutamac = null; this.surukleniyor = null; this.kaydet(h); this.seciliCubuk(); },
      onDoubleClick: e => { if (e.overlay.currentStep === -1 || e.overlay.points.length >= (t.adim || 1)) this.ayarPenceresi(h, e.overlay.id); },
      onClick: e => { if (this.imlec === "silgi") { h.k.removeOverlay({ id: e.overlay.id }); this.secimiDusur(e.overlay.id); this.kaydet(h); } },  // (Q16)
      onRightClick: e => {
        e.preventDefault?.(); this._sagTik = Date.now();
        if (this.cizilen?.id === e.overlay.id) { this.iptal(); return; } // yarım çizimde sağ tık: Esc gibi iptal
        this.sagMenu(h, e.overlay.id, e);
      },
    };
  }

  async cizimBitti(h, o) {
    const ad = o.extendData?.ad, t = ARAC[ad]; if (!t) return;
    if (this.cizilen?.id === o.id) { this.cizilen = null; this.ipucu(h, null); }
    if (t.tamamla) h.k.overrideOverlay({ id: o.id, points: t.tamamla(h.k, o.points) });
    if (t.yaziIste) {
      const yazi = await sor(t.etiket, o.extendData.ayar.yazi || "", { cokSatir: true });
      if (yazi === null) { h.k.removeOverlay({ id: o.id }); this.secimiDusur(o.id); this.bitir(h, ad); return; } // vazgeçildi
      this.ayarDegistir(h, o.id, { yazi }, false);
    }
    this.kaydet(h);
    this.bitir(h, ad);
  }
  bitir(h, ad) {
    if (this.modKoru && ad && ad !== "tarihFiyatAraligi") this.baslat(ad, h);
    else { this.aktifArac = null; this.dugmeleriGuncelle(); }
  }

  // Çoklu çizgi: çift tıklama / Enter ile bitir (son, imleci izleyen noktayı at)
  cokNoktaliBitir() {
    const { h, id, ad } = this.cizilen; const o = h.k.getOverlays({ id })[0]; if (!o) return;
    let pts = o.points.map(p => ({ timestamp: p.timestamp, value: p.value }));
    // Son nokta fareyi izleyen geçici noktadır, ama yalnızca fare son tıklamadan sonra oynadıysa ondan farklıdır;
    // oynamadıysa (çift tık, Enter) son köşeyle aynıdır ve aşağıdaki tekrar süzgeci onu zaten birleştirir (Q10)
    const ham = pts, gezenFarkli = ham.length > 2 && (ham.at(-1).timestamp !== ham.at(-2).timestamp || ham.at(-1).value !== ham.at(-2).value);
    if (gezenFarkli) pts = pts.slice(0, -1);
    pts = pts.filter((p, i) => i === 0 || p.timestamp !== pts[i - 1].timestamp || p.value !== pts[i - 1].value);
    this.cizilen = null; h.k.removeOverlay({ id }); this.ipucu(h, null); this.secimiDusur(id);
    if (pts.length >= 2) { h.k.createOverlay(this.olusturma(h, { ad, ayar: o.extendData.ayar, points: pts })); this.kaydet(h); }
    this.bitir(h, ad);
  }

  // ---------- Kayıt ----------
  overlaylar(h) { return h.k.getOverlays({ groupId: GRUP }).filter(o => o.extendData?.ad && (o.currentStep === -1 || o.points.length >= ARAC[o.extendData.ad].adim)); }
  liste(h) { return h?.s ? (this.veri[h.s.ad] || []) : []; }
  seriKaydet(h) {
    return this.overlaylar(h).filter(o => o.id !== this.cizilen?.id).map(o => ({
      id: o.extendData.kimlik || o.id, ad: o.extendData.ad, points: o.points.map(p => ({ timestamp: p.timestamp, value: p.value })),
      ayar: o.extendData.ayar, kilit: o._kilit ?? o.extendData.kilit ?? (o.lock && !this.hepsiKilitli), gizli: o.extendData.gizli || false, z: zTemiz(o.extendData.z ?? o.zLevel),  // (Q19, Q5)
    }));
  }
  kaydet(h, gecmiseYaz = true) {
    if (!h?.s) return;
    const sembol = h.s.ad, yeni = this.seriKaydet(h);
    const g = (this.gecmis[sembol] ||= { geri: [], ileri: [], son: kopya(this.veri[sembol] || []) });
    if (gecmiseYaz && JSON.stringify(g.son) !== JSON.stringify(yeni)) { g.geri.push(g.son); if (g.geri.length > 100) g.geri.shift(); g.ileri = []; }
    g.son = kopya(yeni);
    this.veri[sembol] = yeni;
    kayit.yaz({ cizimler: this.veri });
    for (const x of this.u.hucreler) if (x !== h && x.s?.ad === sembol) this.yukle(x);
    if (!document.getElementById("nesne-panel").hidden) this.nesneAgaci();
  }
  yukle(h) {
    if (this.cizilen?.h === h) this.iptal();  // çizerken Ctrl+Z araç takılı kalıyordu (Q7)
    h.k.removeOverlay({ groupId: GRUP });
    if (this.secili?.h === h) { this.secili = null; this.seciliCubuk(); }
    for (const c of this.liste(h)) h.k.createOverlay(this.olusturma(h, { ...kopya(c), kimlik: c.id }));
    if (this.coklu?.h === h) this.cokluYenile(); // geri al/yinele sonrası: kalanlarla seçim sürer
  }
  hepsiniYenidenCiz() { for (const h of this.u.hucreler) this.yukle(h); }
  sembolDegisti(h, sembolDegisti) { if (this.cizilen?.h === h) this.iptal(); if (this.coklu?.h === h) this.cokluBirak(); if (sembolDegisti || true) setTimeout(() => this.yukle(h), 0); }
  aktifDegisti() { if (!document.getElementById("nesne-panel")?.hidden) this.nesneAgaci(); }

  geriAl() { this.gecmisAdim("geri", "ileri"); }
  yinele() { this.gecmisAdim("ileri", "geri"); }
  gecmisAdim(kaynak, hedef) {
    const h = this.u.aktif; if (!h?.s) return;
    const g = this.gecmis[h.s.ad]; if (!g || !g[kaynak].length) { bildirim(kaynak === "geri" ? "Geri alınacak bir şey yok" : "Yinelenecek bir şey yok", 1500); return; }
    g[hedef].push(g.son); g.son = g[kaynak].pop();
    this.veri[h.s.ad] = kopya(g.son); kayit.yaz({ cizimler: this.veri });
    for (const x of this.u.hucreler) if (x.s?.ad === h.s.ad) this.yukle(x);
    if (!document.getElementById("nesne-panel").hidden) this.nesneAgaci();
  }

  hepsiniSil(h) { if (!h) return; h.k.removeOverlay({ groupId: GRUP }); this.kaydet(h); }

  // ---------- Tek bir çizim üzerinde işlemler ----------
  bul(h, id) { return h.k.getOverlays({ id })[0]; }
  ayarDegistir(h, id, degisen, kaydet = true) {
    const o = this.bul(h, id); if (!o) return;
    const ayar = { ...o.extendData.ayar, ...degisen };
    h.k.overrideOverlay({ id, extendData: { ...o.extendData, ayar } });
    if (degisen.gorunurluk) this.gorunurlukUygula(h, id);
    if (kaydet) this.kaydet(h);
  }
  // Sağa uzat aç/kapa (üst çubuk ve sağ tık menüsünden tek tıkla)
  sagUzat(h, id) {
    const o = this.bul(h, id); if (!o) return;
    this.ayarDegistir(h, id, { sagUzat: !o.extendData.ayar.sagUzat });
    if (this.secili?.id === id) this.seciliCubuk();
  }
  gorunurlukUygula(h, id) {
    const o = this.bul(h, id); if (!o) return;
    const g = o.extendData.ayar.gorunurluk?.[tfGrubu(h.tf)] ?? true;
    h.k.overrideOverlay({ id, visible: g && !o.extendData.gizli && !this.hepsiGizli });
  }
  kilitle(h, id) { const o = this.bul(h, id); if (!o) return; const k = !(o._kilit ?? o.extendData.kilit ?? o.lock); o._kilit = k; h.k.overrideOverlay({ id, lock: k || this.hepsiKilitli, extendData: { ...o.extendData, kilit: k } }); this.kaydet(h); this.seciliCubuk(); }
  gizle(h, id) { const o = this.bul(h, id); if (!o) return; const gz = !o.extendData.gizli; h.k.overrideOverlay({ id, extendData: { ...o.extendData, gizli: gz }, visible: !gz && !this.hepsiGizli }); this.kaydet(h); }
  klonla(h, id) {
    const o = this.bul(h, id); if (!o) return;
    const adim = TF[h.tf]?.ms || 6e4;  // son iki mumun farkı hafta sonunda çok büyüktü (Q20)
    const pts = o.points.map(p => ({ timestamp: p.timestamp + adim * 5, value: p.value }));
    h.k.createOverlay(this.olusturma(h, { ad: o.extendData.ad, ayar: kopya(o.extendData.ayar), points: pts }));
    this.kaydet(h);
  }
  sil(h, id) { h.k.removeOverlay({ id }); if (this.secili?.id === id) { this.secili = null; this.seciliCubuk(); } this.kaydet(h); }
  sira(h, id, yon) {
    const tum = this.overlaylar(h), z = tum.map(o => zTemiz(o.extendData.z ?? o.zLevel));
    const yeni = yon > 0 ? Math.max(0, ...z) + 1 : Math.min(0, ...z) - 1;
    const o = this.bul(h, id); if (!o) return;
    h.k.overrideOverlay({ id, zLevel: yeni, extendData: { ...o.extendData, z: yeni } }); this.kaydet(h);
  }

  // Seçili çizimin üstündeki küçük araç çubuğu
  seciliCubuk() {
    if (!this.secili && this.coklu) { this.cokluCubuk(); return; }
    document.querySelectorAll(".cizim-cubugu").forEach(x => x.remove());
    if (!this.secili) return;
    const { h, id } = this.secili, o = this.bul(h, id); if (!o) return;
    const a = o.extendData.ayar, t = ARAC[o.extendData.ad];
    const c = document.createElement("div"); c.className = "cizim-cubugu";
    c.addEventListener("mousedown", e => e.stopPropagation());
    const ekle = (el) => { c.appendChild(el); return el; };
    const kucukDugme = (ikon, ad, f) => { const b = document.createElement("button"); b.className = "dugme"; b.innerHTML = ikon; b.title = ad; b.onclick = f; return ekle(b); };
    if (a.renk !== undefined) ekle(renkSec(a.renk, v => this.ayarDegistir(h, id, { renk: v })));
    else if (a.yaziRenk !== undefined) ekle(renkSec(a.yaziRenk, v => this.ayarDegistir(h, id, { yaziRenk: v })));
    if (a.kalinlik !== undefined && a.kalinlik <= 4) ekle(kalinlikSec(a.kalinlik, this.secBirak(v => this.ayarDegistir(h, id, { kalinlik: v }))));
    if (a.stil !== undefined) ekle(stilSec(a.stil, this.secBirak(v => this.ayarDegistir(h, id, { stil: v }))));
    if (uzatilabilir(o)) kucukDugme("⇥", a.sagUzat ? "Sağa uzatmayı kapat" : "Sağa uzat (grafiğin sağ kenarına kadar)", () => this.sagUzat(h, id)).classList.toggle("secili", !!a.sagUzat);
    kucukDugme("⚙", "Ayarlar", () => this.ayarPenceresi(h, id));
    if (["yatay", "yatayIsin", "trend", "isin", "uzatilmis", "paralelKanal", "dikdortgen"].includes(o.extendData.ad)) kucukDugme("⏰", "Bu çizime alarm ekle", () => this.u.alarmlar.cizimAlarmi(h, o));
    if (["uzunPozisyon", "kisaPozisyon"].includes(o.extendData.ad)) kucukDugme("💼", "Sanal emre çevir (giriş, kâr al, zarar kes ve risk bu araçtan)", () => this.u.sanal?.pozisyonAracindan(h, this.bul(h, id)));
    kucukDugme((o._kilit ?? o.lock) ? "🔒" : "🔓", "Kilitle / kilidi aç", () => this.kilitle(h, id));
    kucukDugme("⧉", "Klonla", () => this.klonla(h, id));
    kucukDugme("🗑", "Kaldır (Delete)", () => this.sil(h, id));
    kucukDugme("⋯", "Diğer", e => this.sagMenu(h, id, { pageX: e.clientX, pageY: e.clientY }));
    c.title = t.etiket;
    h.kutu.appendChild(c);
    c.style.left = Math.max(8, (h.kutu.clientWidth - c.offsetWidth) / 2) + "px"; c.style.top = "54px";
  }

  sagMenu(h, id, e) {
    const o = this.bul(h, id); if (!o) return;
    menuKapat();
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
    const oge = (y, f, kisa = "") => this.menuOgesi(m, `${y}${kisa ? `<span class="kisayol">${kisa}</span>` : ""}`, f);
    oge("⚙ Ayarlar…", () => this.ayarPenceresi(h, id));
    oge("⧉ Klonla", () => this.klonla(h, id));  // "Ctrl+Sürükle" kısayolu yoktu (Q8)
    oge("📋 Kopyala", () => { this.pano = { ad: o.extendData.ad, ayar: kopya(o.extendData.ayar), points: o.points.map(p => ({ timestamp: p.timestamp, value: p.value })) }; }, "Ctrl+C");
    oge((o._kilit ?? o.lock) ? "🔓 Kilidi aç" : "🔒 Kilitle", () => this.kilitle(h, id));
    oge(o.extendData.gizli ? "👁 Göster" : "🚫 Gizle", () => this.gizle(h, id));
    oge("⬆ Öne getir", () => this.sira(h, id, 1));
    oge("⬇ Arkaya gönder", () => this.sira(h, id, -1));
    if (uzatilabilir(o)) this.menuOgesi(m, "⇥ Sağa uzat", () => this.sagUzat(h, id), !!o.extendData.ayar.sagUzat);
    if (["yatay", "yatayIsin", "trend", "isin", "uzatilmis", "paralelKanal", "dikdortgen"].includes(o.extendData.ad)) oge("⏰ Alarm ekle…", () => this.u.alarmlar.cizimAlarmi(h, o));
    const ay = document.createElement("div"); ay.className = "ayrac-yatay"; m.appendChild(ay);
    oge("🗑 Kaldır", () => this.sil(h, id), "Del");
    document.body.appendChild(m);
    const x = e.pageX ?? e.x ?? 200, y = e.pageY ?? e.y ?? 200;
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + "px"; m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + "px";
    disariKapat(m);
  }

  // ---------- Ayar penceresi (TradingView'daki gibi sekmeli + şablon) ----------
  ayarPenceresi(h, id) {
    const o = this.bul(h, id); if (!o) return;
    const ad = o.extendData.ad, t = ARAC[ad];
    const eski = { ayar: kopya(o.extendData.ayar), points: o.points.map(p => ({ timestamp: p.timestamp, value: p.value })) };
    let a = kopya(o.extendData.ayar);
    const uygula = (d) => { Object.assign(a, d); this.ayarDegistir(h, id, d, false); };
    const ciz = (k, alanlar) => alanlariCiz(k, alanlar, a, uygula, () => p.sekmeAc(p._sekme || 0));
    const metinVar = t.alanlar.includes("metin") || t.alanlar.includes("yazi");
    const sekmeler = [{ ad: "Stil", ciz: k => { p && (p._sekme = 0); ciz(k, t.alanlar.filter(x => x !== "metin" && x !== "yazi")); } }];
    if (metinVar) sekmeler.push({ ad: "Metin", ciz: k => { p._sekme = 1; ciz(k, t.alanlar.filter(x => x === "metin" || x === "yazi")); } });
    sekmeler.push({ ad: "Koordinatlar", ciz: k => this.koordinatlar(k, h, id) });
    sekmeler.push({ ad: "Görünürlük", ciz: k => {
      baslik(k, "Bu zaman dilimlerinde göster");
      const g = a.gorunurluk || {};
      for (const [kod, etiket] of [["saniye", "Saniye"], ["dakika", "Dakika"], ["saat", "Saat"], ["gun", "Gün"], ["hafta", "Hafta"], ["ay", "Ay"]])
        satir(k, "", onayKutusu(g[kod] ?? true, v => uygula({ gorunurluk: { ...(a.gorunurluk || {}), [kod]: v } }), etiket));
    } });
    let p;
    p = pencere({
      baslik: t.etiket, genislik: 640, sekmeler,
      altSol: k => k.appendChild(dugme("Şablon ▾", e => this.sablonMenusu(e.currentTarget, ad, a, yeni => { a = kopya(yeni); this.ayarDegistir(h, id, yeni, false); p.sekmeAc(0); }), "ikincil")),
      tamam: () => { this.kaydet(h); this.seciliCubuk(); },
      iptal: () => { h.k.overrideOverlay({ id, points: eski.points, extendData: { ...this.bul(h, id).extendData, ayar: eski.ayar } }); this.gorunurlukUygula(h, id); },
    });
    // Stil sekmesi ilk çizildiğinde p henüz yoktu
    p.querySelector(".p-sekmeler button")?.click();
  }

  koordinatlar(k, h, id) {
    const o = this.bul(h, id); if (!o) return;
    const prec = h.s.ondalik;
    o.points.forEach((pt, i) => {
      baslik(k, `${i + 1}. nokta`);
      const fiyat = sayiGir(+pt.value.toFixed(prec), v => this.noktaDegistir(h, id, i, { value: v }), { adim: Math.pow(10, -prec), genislik: 140 });
      // Kutu, grafikte seçili saat dilimiyle (bilgisayarınkiyle değil) gösterilir ve okunur (K18)
      const tz = ayarlar.deger("saatDilimi");
      const zaman = document.createElement("input"); zaman.type = "datetime-local"; zaman.className = "p-yazi"; zaman.style.width = "210px";
      zaman.value = utcdenYerel(pt.timestamp, tz);
      zaman.onchange = () => { const t = yereldenUtc(zaman.value, tz); if (!isNaN(t)) this.noktaDegistir(h, id, i, { timestamp: t }); };
      satir(k, "Fiyat", fiyat);
      satir(k, "Zaman", zaman);
    });
  }
  noktaDegistir(h, id, i, d) {
    const o = this.bul(h, id); if (!o) return;
    const pts = o.points.map(p => ({ timestamp: p.timestamp, value: p.value })); Object.assign(pts[i], d);
    ARAC[o.extendData.ad].hareket?.({ points: pts, performPointIndex: i });
    h.k.overrideOverlay({ id, points: pts });
  }

  sablonMenusu(dugmeEl, ad, a, uygula) {
    const m = document.createElement("div"); m.className = "menu"; m.id = "acik-menu";
    const oge = (y, f) => this.menuOgesi(m, y, f);
    oge("Şablonu farklı kaydet…", async () => {
      const isim = await sor("Şablon adı"); if (!isim) return;
      this.sablonlar[ad] = { ...(this.sablonlar[ad] || {}), [isim]: kopya(a) }; kayit.yaz({ cizimSablonlari: this.sablonlar }); bildirim(`"${isim}" şablonu kaydedildi`);
    });
    oge("Varsayılan olarak kaydet", () => { this.varsayilan[ad] = kopya(a); kayit.yaz({ cizimVarsayilan: this.varsayilan }); bildirim("Bu araç artık bu ayarlarla çizilecek"); });
    oge("Varsayılanlara sıfırla", () => uygula(kopya(ARAC[ad].ayar)));
    const s = this.sablonlar[ad] || {};
    if (Object.keys(s).length) { const h = document.createElement("div"); h.className = "baslik"; h.textContent = "Kayıtlı şablonlar"; m.appendChild(h); }
    for (const isim of Object.keys(s)) {
      const o = this.menuOgesi(m, `${kacis(isim)}<span class="sil" title="Şablonu sil">✕</span>`, () => uygula(kopya(s[isim])));
      o.querySelector(".sil").onclick = e => { e.stopPropagation(); delete s[isim]; kayit.yaz({ cizimSablonlari: this.sablonlar }); o.remove(); };
    }
    document.body.appendChild(m);
    const r = dugmeEl.getBoundingClientRect(); m.style.left = r.left + "px"; m.style.top = Math.max(8, r.top - m.offsetHeight - 4) + "px";
    disariKapat(m);
  }

  // Bir aracı çizmeden önce şablon seçip başlatmak (araç menüsünde sağ tık)
  sablonlaBaslat(ad, isim) { this.varsayilanGecici = this.sablonlar[ad]?.[isim]; this.baslat(ad); }

  // ---------- Kısayollar ----------
  tus(e) {
    const k = e.key.toLowerCase(), h = this.u.aktif;
    if (e.key === "Escape") { if (this.cizilen || this.aktifArac) { this.iptal(); return true; } if (this.coklu) { this.cokluBirak(); return true; } if (this.secili) { this.secili = null; this.seciliCubuk(); return true; } return false; }
    if (e.key === "Enter" && this.cizilen && ARAC[this.cizilen.ad]?.cokNoktali) { this.cokNoktaliBitir(); return true; }
    if ((e.key === "Delete" || e.key === "Backspace") && this.coklu) { this.cokluSil(); return true; }
    if ((e.key === "Delete" || e.key === "Backspace") && this.secili) { this.sil(this.secili.h, this.secili.id); return true; }
    if ((e.ctrlKey || e.metaKey) && k === "c" && this.secili) { const o = this.bul(this.secili.h, this.secili.id); if (o) this.pano = { ad: o.extendData.ad, ayar: kopya(o.extendData.ayar), points: o.points.map(p => ({ timestamp: p.timestamp, value: p.value })) }; bildirim("Çizim kopyalandı", 1200); return true; }
    if ((e.ctrlKey || e.metaKey) && k === "v" && this.pano && h) { h.k.createOverlay(this.olusturma(h, kopya(this.pano))); this.kaydet(h); return true; }
    if (e.altKey && !e.ctrlKey) {
      const harita = { t: "trend", h: "yatay", j: "yatayIsin", v: "dikey", c: "capraz", f: "fib" };
      if (e.shiftKey && k === "r") { e.preventDefault(); this.baslat("dikdortgen"); return true; }
      if (harita[k]) { e.preventDefault(); this.baslat(harita[k]); return true; }
    }
    return false;
  }

  // ---------- Nesne ağacı ----------
  nesneAgaci() {
    const kutu = document.getElementById("nesne-panel"), h = this.u.aktif;
    kutu.innerHTML = `<div class="panel-ust">Nesne ağacı</div><div class="panel-govde"></div>`;
    const g = kutu.querySelector(".panel-govde");
    if (!h?.s) return;
    const bolum = (y) => { const d = document.createElement("div"); d.className = "p-bolum"; d.style.margin = "12px 12px 4px"; d.textContent = y; g.appendChild(d); };
    bolum(`${h.s.ad} · çizimler`);
    const ol = this.overlaylar(h);
    if (!ol.length) g.insertAdjacentHTML("beforeend", `<div class="bos-yazi">Bu sembolde çizim yok.<br>Sol çubuktan bir araç seç.</div>`);
    for (const o of ol.slice().reverse()) {
      const t = ARAC[o.extendData.ad], d = document.createElement("div"); d.className = "nesne" + (this.secili?.id === o.id ? " secili" : "");
      const kilitli = o._kilit ?? o.lock;
      d.innerHTML = `<span>${t.ikon}</span><span class="ad">${t.etiket}${o.extendData.ayar.yazi ? ` <span class="soluk">“${kacis(o.extendData.ayar.yazi.slice(0, 20))}”</span>` : ""}</span>
        <button title="Göster/gizle">${o.extendData.gizli ? "🚫" : "👁"}</button><button title="Kilitle">${kilitli ? "🔒" : "🔓"}</button><button title="Kaldır">🗑</button>`;
      const [gz, kl, sl] = d.querySelectorAll("button");
      gz.onclick = e => { e.stopPropagation(); this.gizle(h, o.id); };
      kl.onclick = e => { e.stopPropagation(); this.kilitle(h, o.id); this.nesneAgaci(); };
      sl.onclick = e => { e.stopPropagation(); this.sil(h, o.id); };
      d.onclick = () => this.ayarPenceresi(h, o.id);
      g.appendChild(d);
    }
    bolum("Göstergeler");
    this.u.gostergeler.nesneListesi(h, g);
  }
}

// ---------- Ayar penceresindeki alanlar ----------
// Aracın ayarlarında sağa uzatma var mı (eski kayıtlarda alan olmayabilir, aracın varsayılanına bak)
const uzatilabilir = o => "sagUzat" in (ARAC[o.extendData.ad]?.ayar || {});
const ONAY_ETIKET = { ortaNokta: "Orta noktayı göster", fiyatEtiketleri: "Fiyat etiketleri", istatistik: "İstatistikleri göster", fiyatEtiketi: "Fiyat ölçeğinde etiket", ortaCizgi: "Orta çizgi", izgara: "Izgara", acilar: "Açılar", oranlar: "Oranları göster", kapali: "Kapalı şekil", sagUzat: "Sağa uzat" };
export function alanlariCiz(k, alanlar, a, d, yenidenCiz) {
  const v = (x) => a[x];
  const set = (x) => (deger) => d({ [x]: deger });
  for (const alan of alanlar) {
    switch (alan) {
      case "cizgi": satir(k, "Çizgi", renkSec(v("renk"), set("renk")), kalinlikSec(v("kalinlik"), set("kalinlik")), stilSec(v("stil"), set("stil"))); break;
      case "renk": satir(k, "Renk", renkSec(v("renk"), set("renk"))); break;
      case "kalinlikBuyuk": satir(k, "Kalınlık", sayiGir(v("kalinlik"), set("kalinlik"), { min: 1, max: 60 })); break;
      case "uzat": satir(k, "", onayKutusu(v("solUzat"), set("solUzat"), "Sola uzat"), onayKutusu(v("sagUzat"), set("sagUzat"), "Sağa uzat")); break;
      case "dolgu": satir(k, "", onayKutusu(v("dolgu"), set("dolgu"), "Arkaplan"), renkSec(v("dolguRenk"), set("dolguRenk"))); break;
      case "sapma": satir(k, "Sapma", sayiGir(v("sapma"), set("sapma"), { min: 0, max: 10, adim: 0.1 })); break;
      case "yazi":
        satir(k, "Metin", yaziGir(v("yazi"), set("yazi"), { genislik: 300 }));
        satir(k, "", renkSec(v("yaziRenk"), set("yaziRenk")), secim([10, 11, 12, 14, 16, 20, 24, 28, 32, 40].map(x => [x, x]), v("yaziBoyut"), x => d({ yaziBoyut: +x })),
          onayKutusu(v("kalin"), set("kalin"), "Kalın"), onayKutusu(v("italik"), set("italik"), "İtalik"));
        break;
      case "yaziKonum": satir(k, "Metin konumu", secim([["sol", "Sol"], ["orta", "Orta"], ["sag", "Sağ"]], v("yaziKonum"), set("yaziKonum"))); break;
      case "metin": {
        const t = document.createElement("textarea"); t.className = "p-metin"; t.value = v("yazi") || ""; t.oninput = () => d({ yazi: t.value });
        k.appendChild(t);
        satir(k, "Yazı", renkSec(v("yaziRenk"), set("yaziRenk")), secim([10, 11, 12, 14, 16, 20, 24, 28, 32, 40].map(x => [x, x]), v("yaziBoyut"), x => d({ yaziBoyut: +x })),
          onayKutusu(v("kalin"), set("kalin"), "Kalın"), onayKutusu(v("italik"), set("italik"), "İtalik"));
        if (a.arkaplan !== undefined) satir(k, "", onayKutusu(v("arkaplan"), set("arkaplan"), "Arkaplan"), renkSec(v("arkaplanRenk"), set("arkaplanRenk")));
        if (a.kenarlik !== undefined) satir(k, "", onayKutusu(v("kenarlik"), set("kenarlik"), "Kenarlık"), renkSec(v("kenarRenk"), set("kenarRenk")));
        if (a.isaretRenk !== undefined) satir(k, "İşaret rengi", renkSec(v("isaretRenk"), set("isaretRenk")));
        break;
      }
      case "metinRenk": satir(k, "Yazı", renkSec(v("yaziRenk"), set("yaziRenk")), secim([10, 11, 12, 14, 16, 20].map(x => [x, x]), v("yaziBoyut"), x => d({ yaziBoyut: +x }))); break;
      case "desenYazi": satir(k, "Etiketler", renkSec(v("yaziRenk"), set("yaziRenk")), secim([10, 11, 12, 14, 16, 20].map(x => [x, x]), v("yaziBoyut"), x => d({ yaziBoyut: +x }))); break;
      case "fibCizgi":
        satir(k, "", onayKutusu(v("trendGoster"), set("trendGoster"), "Trend çizgisi"), renkSec(v("trendRenk"), set("trendRenk")));
        satir(k, "Seviye çizgileri", kalinlikSec(v("kalinlik"), set("kalinlik")), stilSec(v("stil"), set("stil")));
        break;
      case "fibSecenek":
        satir(k, "", onayKutusu(v("ters"), set("ters"), "Ters çevir"), onayKutusu(v("fiyatlar"), set("fiyatlar"), "Fiyatlar"), onayKutusu(v("oranlar"), set("oranlar"), "Seviyeler"));
        satir(k, "Seviye biçimi", secim([["oran", "Değerler"], ["yuzde", "Yüzde"]], v("oranYuzde") ? "yuzde" : "oran", x => d({ oranYuzde: x === "yuzde" })));
        satir(k, "Etiketler", secim([["sol", "Sol"], ["sag", "Sağ"]], v("etiketSol") ? "sol" : "sag", x => d({ etiketSol: x === "sol" })), secim([["ust", "Üst"], ["alt", "Alt"]], v("etiketUst") ? "ust" : "alt", x => d({ etiketUst: x === "ust" })));
        satir(k, "", onayKutusu(v("arkaplan"), set("arkaplan"), "Arkaplan"), sayiGir(Math.round((v("saydamlik") || 0) * 100), x => d({ saydamlik: x / 100 }), { min: 0, max: 100, genislik: 70 }), Object.assign(document.createElement("span"), { textContent: "% opaklık", className: "p-ek" }));
        break;
      case "seviyeler": {
        baslik(k, "Seviyeler");
        const tablo = document.createElement("div"); tablo.style.display = "grid"; tablo.style.gridTemplateColumns = "repeat(2, 1fr)"; tablo.style.gap = "4px 16px";
        const sev = a.seviyeler || [];
        sev.forEach((s, i) => {
          const r = document.createElement("div"); r.style.display = "flex"; r.style.alignItems = "center"; r.style.gap = "6px";
          const guncelle = (deg) => { const yeni = sev.map((x, j) => (j === i ? { ...x, ...deg } : x)); a.seviyeler = yeni; d({ seviyeler: yeni }); };
          r.append(onayKutusu(s.acik, x => guncelle({ acik: x })), sayiGir(s.deger, x => guncelle({ deger: x }), { adim: 0.001, genislik: 84 }), renkSec(s.renk, x => guncelle({ renk: x })));
          tablo.appendChild(r);
        });
        k.appendChild(tablo);
        k.appendChild(dugme("+ Seviye ekle", () => { const yeni = [...sev, { deger: 1.5, renk: "#2962ff", acik: true }]; a.seviyeler = yeni; d({ seviyeler: yeni }); yenidenCiz(); }, "ikincil"));
        break;
      }
      case "pozisyon":
        satir(k, "Hesap büyüklüğü", sayiGir(v("hesap"), set("hesap"), { min: 0, adim: 100, genislik: 120 }));
        satir(k, "Risk", sayiGir(v("risk"), set("risk"), { min: 0, adim: 0.1 }), secim([["yuzde", "%"], ["tutar", "Tutar"]], v("riskTip"), set("riskTip")));
        satir(k, "Miktar ondalığı", sayiGir(v("ondalikMiktar"), set("ondalikMiktar"), { min: 0, max: 8 }));
        satir(k, "Hedef rengi", renkSec(v("hedefRenk"), set("hedefRenk")));
        satir(k, "Zarar rengi", renkSec(v("zararRenk"), set("zararRenk")));
        satir(k, "", onayKutusu(v("etiketler"), set("etiketler"), "Etiketleri göster"));
        break;
      case "hacimProfili":
        satir(k, "Satır sayısı", sayiGir(v("satir"), set("satir"), { min: 4, max: 200 }));
        satir(k, "Genişlik (%)", sayiGir(v("genislik"), set("genislik"), { min: 5, max: 100 }));
        satir(k, "Değer alanı (%)", sayiGir(v("degerAlani"), set("degerAlani"), { min: 10, max: 100 }));
        satir(k, "Yukarı hacim", renkSec(v("yukariRenk"), set("yukariRenk")), renkSec(v("yukariDARenk"), set("yukariDARenk")));
        satir(k, "Aşağı hacim", renkSec(v("asagiRenk"), set("asagiRenk")), renkSec(v("asagiDARenk"), set("asagiDARenk")));
        satir(k, "POC", renkSec(v("pocRenk"), set("pocRenk")));
        satir(k, "", onayKutusu(v("kutu"), set("kutu"), "Aralık kutusu"));
        break;
      case "bantlar": satir(k, "", onayKutusu(v("bantlar"), set("bantlar"), "Bantlar"), sayiGir(v("bantCarpan"), set("bantCarpan"), { min: 0.1, max: 5, adim: 0.1 }), renkSec(v("bantRenk"), set("bantRenk"))); break;
      default:
        if (ONAY_ETIKET[alan]) satir(k, "", onayKutusu(v(alan), set(alan), ONAY_ETIKET[alan]));
    }
  }
}
